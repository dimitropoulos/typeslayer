//! The Type Graph of the app, as an image.
//!
//! The app simulates it on the GPU, in a window. There may be neither here, so this does the same without them: the
//! forces, their settings and the colors are the ones of the app. It doesn't have to be watched while it settles, so
//! that takes as long as the computer needs for it, and the same types always give the same image.

use super::{
    bench::Run,
    insights::describe,
    report::{Paths, count, describe_with_place},
};
use crate::{type_graph::LinkKind, validate::types_json::ResolvedType};
use font8x8::UnicodeFonts;
use image::{ImageEncoder, codecs::png};
use rayon::prelude::*;
use std::{
    fmt::Write,
    time::{Duration, Instant},
};

pub const DEFAULT_SECONDS: u32 = 10;
const MAX_SECONDS: u32 = 60;
/// The app takes a step for every frame that it draws
const STEPS_PER_SECOND: u32 = 60;
/// Agents don't wait forever, so an extremely large graph is drawn before it has settled.
const MAX_TIME: Duration = Duration::from_secs(25);

/// The image that the user gets. The agent gets one of half this size.
const WIDTH: usize = 2400;
const HEIGHT: usize = 1800;
const BACKGROUND: [f32; 3] = [0.03, 0.03, 0.04];
/// Hovering shows what a type is in the app, but not in an image.
const MAX_LABELS: usize = 12;

// These are the settings of the app, and the defaults of cosmos.gl for what it doesn't set.
const SPACE_CENTER: f32 = 4096.0;
const SEED_CENTER: (f32, f32) = (4150.6, 4150.3);
const SEED_RADIUS: f32 = 1300.0;
const GRAVITY: f32 = 0.25;
const REPULSION: f32 = 1.0;
const LINK_DISTANCE: f32 = 10.0;
/// In pixels, for when it's zoomed in on a few types
const MAX_LINK_WIDTH: f32 = 4.0;
const MAX_POINT_SIZE: f32 = 14.0;
/// How much of `LINK_DISTANCE` is added at random, so that a hub doesn't get a perfect circle around it
const LINK_VARIATION: f32 = 0.2;
const FRICTION: f32 = 0.85;
const ALPHA_MIN: f32 = 0.001;
const DECAY: f32 = 5000.0;
const POINT_SIZE: f32 = 2.0;
const LINK_WIDTH: f32 = 0.55;
const LINK_OPACITY: f32 = 0.8;
/// Long lines are less visible, or they'd cover everything else. In pixels, and this image has twice as many as a window.
const LINK_FADE: (f32, f32) = (100.0, 300.0);
const MIN_LINK_FADE: f32 = 0.25;

/// A group of points that's far enough away counts as one. This is its size, relative to the distance.
const THETA: f32 = 0.9;
/// Points at the same place can't be split up forever
const MAX_DEPTH: u32 = 16;
const MAX_LEAF: usize = 8;
/// For fewer points than this, it's not worth it to use another thread
const MIN_LENGTH: usize = 256;

/// The same order and colors as in the app
const RELATIONS: [(LinkKind, &str, [u8; 3]); 20] = [
    (LinkKind::UnionTypes, "union", [255, 0, 0]),
    (LinkKind::IntersectionTypes, "intersection", [0, 255, 0]),
    (LinkKind::TypeArguments, "type arguments", [0, 0, 255]),
    (LinkKind::InstantiatedType, "instantiated", [255, 255, 0]),
    (
        LinkKind::AliasTypeArguments,
        "generic arguments",
        [255, 0, 255],
    ),
    (
        LinkKind::ConditionalCheckType,
        "conditional check",
        [0, 255, 255],
    ),
    (
        LinkKind::ConditionalExtendsType,
        "conditional extends",
        [255, 128, 0],
    ),
    (
        LinkKind::ConditionalFalseType,
        "conditional false",
        [128, 0, 255],
    ),
    (
        LinkKind::ConditionalTrueType,
        "conditional true",
        [0, 255, 128],
    ),
    (
        LinkKind::IndexedAccessObjectType,
        "indexed access object",
        [255, 128, 128],
    ),
    (
        LinkKind::IndexedAccessIndexType,
        "indexed access index",
        [128, 255, 0],
    ),
    (LinkKind::KeyofType, "keyof", [0, 128, 255]),
    (
        LinkKind::ReverseMappedSourceType,
        "reverse mapped source",
        [128, 128, 128],
    ),
    (
        LinkKind::ReverseMappedMappedType,
        "reverse mapped mapped",
        [179, 179, 0],
    ),
    (
        LinkKind::ReverseMappedConstraintType,
        "reverse mapped constraint",
        [0, 179, 179],
    ),
    (
        LinkKind::SubstitutionBaseType,
        "substitution base",
        [255, 191, 0],
    ),
    (LinkKind::ConstraintType, "constraint", [191, 0, 255]),
    (
        LinkKind::EvolvingArrayElementType,
        "evolving array element",
        [0, 255, 191],
    ),
    (
        LinkKind::EvolvingArrayFinalType,
        "evolving array final",
        [255, 64, 0],
    ),
    (LinkKind::AliasType, "alias", [0, 191, 255]),
];

type Position = [f32; 2];

struct Link {
    source: u32,
    target: u32,
    /// the index in `RELATIONS`
    relation: u8,
}

/// Where everything ended up
pub struct Layout {
    seconds: u32,
    /// how far it got, if it took too long
    settled: f32,
    positions: Vec<Position>,
    links: Vec<Link>,
    /// how many links every type has
    degrees: Vec<u32>,
}

impl std::fmt::Debug for Layout {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Layout of {} types", self.positions.len())
    }
}

/// Which links a point has, in one direction
struct Neighbors {
    /// where the ones of each point start, and where the last ones end
    offsets: Vec<u32>,
    /// the other point, how strong it pulls, and the distance where it stops
    links: Vec<(u32, f32, f32)>,
}

impl Neighbors {
    fn new(links: &[Link], degrees: &[u32], ends: impl Fn(&Link) -> (u32, u32)) -> Self {
        let mut offsets = vec![0u32; degrees.len() + 1];
        for link in links {
            offsets[ends(link).0 as usize + 1] += 1;
        }
        for index in 1..offsets.len() {
            offsets[index] += offsets[index - 1];
        }
        let mut next = offsets.clone();
        let mut neighbors = vec![(0, 0.0, 0.0); links.len()];
        // xorshift, always from the same start
        let mut random = 0x9E37_79B9_u32;
        for link in links {
            random ^= random << 13;
            random ^= random >> 17;
            random ^= random << 5;
            let variation = 1.0 + LINK_VARIATION * (random as f32 / u32::MAX as f32);
            let (point, other) = ends(link);
            let (own, its) = (degrees[point as usize], degrees[other as usize]);
            // the one with the most links moves the least
            let bias = its as f32 / (own + its).max(1) as f32;
            let strength = (1.0 / own.min(its).max(1) as f32).sqrt();
            let slot = &mut next[point as usize];
            neighbors[*slot as usize] = (other, strength * bias, LINK_DISTANCE * variation);
            *slot += 1;
        }
        Self {
            offsets,
            links: neighbors,
        }
    }

    fn pull(&self, positions: &[Position], point: usize, alpha: f32) -> Position {
        let [px, py] = positions[point];
        let mut velocity = [0.0, 0.0];
        let range = self.offsets[point] as usize..self.offsets[point + 1] as usize;
        for (other, strength, distance) in &self.links[range] {
            let [ox, oy] = positions[*other as usize];
            let x = ox - (px + velocity[0]);
            let y = oy - (py + velocity[1]);
            let length = (x * x + y * y).sqrt().max(distance * 0.99);
            let pull = (length - distance) / length * alpha * strength;
            velocity[0] += x * pull;
            velocity[1] += y * pull;
        }
        velocity
    }
}

/// A square with points in it
struct Cell {
    center: Position,
    mass: f32,
    size: f32,
    /// the points, in the order of the tree
    from: u32,
    to: u32,
    /// The cell after this one and everything in it. They're in depth-first order, so the one right after it is its first
    /// child.
    next: u32,
    is_leaf: bool,
}

/// The points by where they are, for the repulsion between all of them (Barnes-Hut)
#[derive(Default)]
struct Tree {
    /// the place on a curve that keeps what's close together, and the point
    order: Vec<(u32, u32)>,
    points: Vec<Position>,
    cells: Vec<Cell>,
}

/// Puts a zero between all bits
fn spread(n: u32) -> u32 {
    let mut n = n & 0xFFFF;
    n = (n | n << 8) & 0x00FF_00FF;
    n = (n | n << 4) & 0x0F0F_0F0F;
    n = (n | n << 2) & 0x3333_3333;
    (n | n << 1) & 0x5555_5555
}

impl Tree {
    fn rebuild(&mut self, positions: &[Position]) {
        let (min, max) = bounds(positions.iter());
        let size = (max[0] - min[0]).max(max[1] - min[1]).max(1.0) * 1.0001;
        let scale = 65536.0 / size;
        self.order.clear();
        self.order
            .par_extend(positions.par_iter().enumerate().map(|(index, [x, y])| {
                let code = spread(((x - min[0]) * scale) as u32)
                    | spread(((y - min[1]) * scale) as u32) << 1;
                (code, index as u32)
            }));
        self.order.par_sort_unstable();
        self.points.clear();
        let order = &self.order;
        self.points.par_extend(
            order
                .par_iter()
                .map(|(_, index)| positions[*index as usize]),
        );
        self.cells.clear();
        self.divide(0, self.order.len(), 0, size);
    }

    fn divide(&mut self, from: usize, to: usize, depth: u32, size: f32) {
        let index = self.cells.len();
        let points = &self.points[from..to];
        let mass = points.len() as f32;
        let sum = points.iter().fold([0.0f64, 0.0f64], |[x, y], p| {
            [x + p[0] as f64, y + p[1] as f64]
        });
        let is_leaf = to - from <= MAX_LEAF || depth == MAX_DEPTH;
        self.cells.push(Cell {
            center: [(sum[0] / mass as f64) as f32, (sum[1] / mass as f64) as f32],
            mass,
            size,
            from: from as u32,
            to: to as u32,
            next: 0,
            is_leaf,
        });
        if !is_leaf {
            let shift = 2 * (MAX_DEPTH - 1 - depth);
            let mut start = from;
            for quadrant in 0..4 {
                let end = start
                    + self.order[start..to]
                        .partition_point(|(code, _)| (code >> shift) & 3 <= quadrant);
                if end > start {
                    self.divide(start, end, depth + 1, size / 2.0);
                }
                start = end;
            }
        }
        self.cells[index].next = self.cells.len() as u32;
    }

    /// `index` is in the order of the tree
    fn push(&self, index: usize, alpha: f32, max_step: f32) -> Position {
        let [px, py] = self.points[index];
        let mut near = [0.0, 0.0];
        let mut far = [0.0, 0.0];
        // it gets weaker with the distance, and it stays the same within a distance of 1
        let push = |velocity: &mut Position, x: f32, y: f32, squared: f32, mass: f32| {
            let squared = if squared < 1.0 {
                squared.sqrt()
            } else {
                squared
            };
            let length = (x * x + y * y).sqrt();
            let force = alpha * REPULSION * mass / squared.sqrt() / length;
            velocity[0] += x * force;
            velocity[1] += y * force;
        };
        let mut current = 0;
        while let Some(cell) = self.cells.get(current) {
            let x = px - cell.center[0];
            let y = py - cell.center[1];
            let squared = x * x + y * y;
            if cell.size * cell.size < THETA * THETA * squared {
                push(&mut far, x, y, squared, cell.mass);
                current = cell.next as usize;
                continue;
            }
            if !cell.is_leaf {
                current += 1;
                continue;
            }
            for other in cell.from as usize..cell.to as usize {
                if other == index {
                    continue;
                }
                let mut x = px - self.points[other][0];
                let mut y = py - self.points[other][1];
                let mut squared = x * x + y * y;
                if squared <= 0.0 {
                    // at the same place, so any direction will do as long as it's not the same one for both
                    let angle = index as f32 * 2.399_963;
                    (x, y) = (angle.cos() * 1e-5, angle.sin() * 1e-5);
                    squared = x * x + y * y;
                }
                push(&mut near, x, y, squared, 1.0);
            }
            current = cell.next as usize;
        }
        let speed = (near[0] * near[0] + near[1] * near[1]).sqrt();
        if speed > max_step {
            near = near.map(|v| v * max_step / speed);
        }
        [near[0] + far[0], near[1] + far[1]]
    }
}

fn bounds<'a>(positions: impl Iterator<Item = &'a Position>) -> (Position, Position) {
    positions.fold(
        ([f32::INFINITY; 2], [f32::NEG_INFINITY; 2]),
        |(min, max), [x, y]| {
            (
                [min[0].min(*x), min[1].min(*y)],
                [max[0].max(*x), max[1].max(*y)],
            )
        },
    )
}

fn move_all(positions: &mut [Position], velocities: &[Position]) {
    positions
        .par_iter_mut()
        .with_min_len(MIN_LENGTH)
        .zip(velocities)
        .for_each(|(position, velocity)| {
            for axis in 0..2 {
                let step = velocity[axis] * FRICTION;
                if step.is_finite() {
                    position[axis] += step;
                }
            }
        });
}

impl Layout {
    pub fn new(types: &[ResolvedType], seconds: Option<u32>) -> Self {
        let seconds = Self::seconds(seconds);
        // the first type isn't one, it's there because the ids start at 1
        let amount = types.len().saturating_sub(1);
        let mut links: Vec<Link> = types
            .par_iter()
            .flat_map_iter(ResolvedType::get_relationships)
            .filter(|link| {
                (1..=amount).contains(&link.source) && (1..=amount).contains(&link.target)
            })
            .filter_map(|link| {
                let relation = RELATIONS.iter().position(|(kind, ..)| *kind == link.kind)?;
                Some(Link {
                    source: link.source as u32 - 1,
                    target: link.target as u32 - 1,
                    relation: relation as u8,
                })
            })
            .collect();
        links.sort_by_key(|link| link.relation);
        let mut degrees = vec![0u32; amount];
        for link in &links {
            degrees[link.source as usize] += 1;
            degrees[link.target as usize] += 1;
        }

        let golden_angle = std::f32::consts::PI * (3.0 - 5.0f32.sqrt());
        let mut positions: Vec<Position> = (1..=amount)
            .map(|t| {
                // as f64, because the angles get large
                let angle = (t as f64 * golden_angle as f64) % std::f64::consts::TAU;
                let radius = (t as f64 / amount as f64).sqrt() * SEED_RADIUS as f64;
                [
                    SEED_CENTER.0 + (angle.cos() * radius) as f32,
                    SEED_CENTER.1 + (angle.sin() * radius) as f32,
                ]
            })
            .collect();

        let outgoing = Neighbors::new(&links, &degrees, |link| (link.source, link.target));
        let incoming = Neighbors::new(&links, &degrees, |link| (link.target, link.source));
        let started = Instant::now();
        let steps = seconds * STEPS_PER_SECOND;
        let mut done = 0;
        let mut alpha = 1.0f32;
        let decay = 1.0 - ALPHA_MIN.powf(1.0 / DECAY);
        let mut tree = Tree::default();
        let mut velocities = vec![[0.0, 0.0]; amount];
        // twice a cell of the finest grid that the app would use
        let grid = (amount as f32).sqrt().ceil() as u32;
        let max_step = 4.0 * SPACE_CENTER / grid.next_power_of_two().max(8) as f32;
        while done < steps && started.elapsed() < MAX_TIME {
            for position in &mut positions {
                for axis in position.iter_mut() {
                    *axis += (SPACE_CENTER - *axis) * alpha * GRAVITY * 0.1 * FRICTION;
                }
            }

            tree.rebuild(&positions);
            let pushes: Vec<(u32, Position)> = tree
                .order
                .par_iter()
                .with_min_len(MIN_LENGTH)
                .enumerate()
                .map(|(index, (_, point))| (*point, tree.push(index, alpha, max_step)))
                .collect();
            for (point, push) in pushes {
                velocities[point as usize] = push;
            }
            move_all(&mut positions, &velocities);

            for neighbors in [&outgoing, &incoming] {
                velocities
                    .par_iter_mut()
                    .with_min_len(MIN_LENGTH)
                    .enumerate()
                    .for_each(|(point, velocity)| {
                        *velocity = neighbors.pull(&positions, point, alpha);
                    });
                move_all(&mut positions, &velocities);
            }
            alpha -= alpha * decay;
            done += 1;
        }
        Self {
            seconds,
            settled: done as f32 / STEPS_PER_SECOND as f32,
            positions,
            links,
            degrees,
        }
    }

    fn seconds(seconds: Option<u32>) -> u32 {
        seconds.unwrap_or(DEFAULT_SECONDS).clamp(1, MAX_SECONDS)
    }

    pub fn is_for(&self, seconds: Option<u32>) -> bool {
        self.seconds == Self::seconds(seconds)
    }
}

type Color = [f32; 3];

struct Canvas {
    width: usize,
    height: usize,
    pixels: Vec<Color>,
}

/// A character is this many pixels wide and high, before it's made larger
const GLYPH: usize = 8;

impl Canvas {
    fn new(width: usize, height: usize) -> Self {
        Self {
            width,
            height,
            pixels: vec![BACKGROUND; width * height],
        }
    }

    fn blend(&mut self, x: i32, y: i32, color: Color, alpha: f32) {
        if x < 0 || y < 0 || x as usize >= self.width || y as usize >= self.height {
            return;
        }
        let pixel = &mut self.pixels[y as usize * self.width + x as usize];
        for (old, new) in pixel.iter_mut().zip(color) {
            *old += (new - *old) * alpha;
        }
    }

    fn line(&mut self, from: Position, to: Position, width: f32, color: Color, alpha: f32) {
        let Some((from, to)) = self.clip(from, to) else {
            return;
        };
        // what's thinner than a pixel is a pixel that's less visible
        let alpha = alpha * width.min(1.0);
        let half = width.max(1.0) / 2.0;
        let (dx, dy) = (to[0] - from[0], to[1] - from[1]);
        let is_steep = dy.abs() > dx.abs();
        let (along, across) = if is_steep { (1, 0) } else { (0, 1) };
        let (from, to) = if from[along] <= to[along] {
            (from, to)
        } else {
            (to, from)
        };
        let length = (to[along] - from[along]).max(1e-6);
        let slope = (to[across] - from[across]) / length;
        // the distance to a line that isn't straight is less than what it looks like along an axis
        let slant = (1.0 + slope * slope).sqrt();
        let reach = (half + 0.5) * slant;
        for step in from[along].round() as i32..=to[along].round() as i32 {
            let middle = from[across] + (step as f32 - from[along]) * slope;
            for side in (middle - reach).ceil() as i32..=(middle + reach).floor() as i32 {
                let distance = (side as f32 - middle).abs() / slant;
                let coverage = (half + 0.5 - distance).clamp(0.0, 1.0);
                let (x, y) = if is_steep { (side, step) } else { (step, side) };
                self.blend(x, y, color, alpha * coverage);
            }
        }
    }

    /// The part of a line that's in the image
    fn clip(&self, from: Position, to: Position) -> Option<(Position, Position)> {
        let direction = [to[0] - from[0], to[1] - from[1]];
        let (mut start, mut end) = (0.0f32, 1.0f32);
        for (axis, size) in [(0, self.width), (1, self.height)] {
            let (low, high) = (-2.0 - from[axis], size as f32 + 2.0 - from[axis]);
            if direction[axis].abs() < 1e-6 {
                if low > 0.0 || high < 0.0 {
                    return None;
                }
                continue;
            }
            let (a, b) = (low / direction[axis], high / direction[axis]);
            start = start.max(a.min(b));
            end = end.min(a.max(b));
        }
        let at = |t: f32| [from[0] + direction[0] * t, from[1] + direction[1] * t];
        (start <= end).then(|| (at(start), at(end)))
    }

    fn point(&mut self, [x, y]: Position, diameter: f32, color: Color, alpha: f32) {
        let alpha = alpha * (diameter * diameter).min(1.0);
        let radius = diameter.max(1.0) / 2.0;
        let reach = radius + 0.5;
        for py in (y - reach).floor() as i32..=(y + reach).ceil() as i32 {
            for px in (x - reach).floor() as i32..=(x + reach).ceil() as i32 {
                let distance = ((px as f32 - x).powi(2) + (py as f32 - y).powi(2)).sqrt();
                let coverage = (radius + 0.5 - distance).clamp(0.0, 1.0);
                self.blend(px, py, color, alpha * coverage);
            }
        }
    }

    fn rectangle(&mut self, [x, y, width, height]: [i32; 4], color: Color, alpha: f32) {
        for py in y..y + height {
            for px in x..x + width {
                self.blend(px, py, color, alpha);
            }
        }
    }

    fn text(&mut self, x: i32, y: i32, scale: i32, color: Color, text: &str) {
        for (index, character) in text.chars().enumerate() {
            let glyph = font8x8::BASIC_FONTS
                .get(character)
                .or_else(|| font8x8::BASIC_FONTS.get('?'))
                .unwrap_or_default();
            let left = x + (index * GLYPH) as i32 * scale;
            for (row, bits) in glyph.iter().enumerate() {
                for column in 0..GLYPH {
                    if bits & 1 << column != 0 {
                        let x = left + column as i32 * scale;
                        let y = y + row as i32 * scale;
                        self.rectangle([x, y, scale, scale], color, 1.0);
                    }
                }
            }
        }
    }

    /// Half the size
    fn halve(&self) -> Self {
        let (width, height) = (self.width / 2, self.height / 2);
        let pixels = (0..width * height)
            .map(|index| {
                let first = index / width * 2 * self.width + index % width * 2;
                let four = [first, first + 1, first + self.width, first + self.width + 1];
                [0, 1, 2].map(|i| four.iter().map(|p| self.pixels[*p][i]).sum::<f32>() / 4.0)
            })
            .collect();
        Self {
            width,
            height,
            pixels,
        }
    }

    fn png(&self) -> Result<Vec<u8>, String> {
        let bytes: Vec<u8> = self
            .pixels
            .iter()
            .flatten()
            .map(|value| (value.clamp(0.0, 1.0) * 255.0).round() as u8)
            .collect();
        let mut png = Vec::new();
        png::PngEncoder::new_with_quality(
            &mut png,
            png::CompressionType::Default,
            png::FilterType::Adaptive,
        )
        .write_image(
            &bytes,
            self.width as u32,
            self.height as u32,
            image::ExtendedColorType::Rgb8,
        )
        .map_err(|e| format!("Couldn't write the image: {e}"))?;
        Ok(png)
    }
}

pub struct Picture {
    /// for the user, as a file
    pub large: Vec<u8>,
    /// for the agent
    pub small: Vec<u8>,
    /// what's in it
    pub description: String,
}

fn text_width(text: &str, scale: i32) -> i32 {
    (text.chars().count() * GLYPH) as i32 * scale
}

fn shorten(text: &str, max: usize) -> String {
    match text.char_indices().nth(max) {
        Some((end, _)) => format!("{}...", &text[..end]),
        None => text.to_string(),
    }
}

/// `focus` is the id of a type, to only show what that's connected to
pub fn draw(
    layout: &Layout,
    run: &Run,
    focus: Option<usize>,
    paths: &Paths,
) -> Result<Picture, String> {
    let amount = layout.positions.len();
    if focus.is_some_and(|id| id == 0 || id > amount) {
        return Err(format!(
            "There's no such type. Benchmark {} has ids from 1 to {amount}, and they're different in every benchmark.",
            run.number
        ));
    }
    // from here on it's about positions, and those start at 0
    let focus = focus.map(|id| id as u32 - 1);
    let is_around = |link: &Link| focus.is_some_and(|f| link.source == f || link.target == f);
    let mut near = vec![focus.is_none(); amount];
    if let Some(focus) = focus {
        near[focus as usize] = true;
        for link in layout.links.iter().filter(|link| is_around(link)) {
            near[link.source as usize] = true;
            near[link.target as usize] = true;
        }
    }

    let (mut min, mut max) = bounds(
        layout
            .positions
            .iter()
            .zip(&near)
            .filter(|(_, near)| **near)
            .map(|(position, _)| position),
    );
    for axis in 0..2 {
        let missing = 60.0 - (max[axis] - min[axis]);
        if missing > 0.0 {
            min[axis] -= missing / 2.0;
            max[axis] += missing / 2.0;
        }
    }
    const SCALE: i32 = 3;
    const LINE: i32 = GLYPH as i32 * SCALE;
    let margin = 40;
    let title = format!(
        "{} types, {} links",
        count(amount as u64),
        count(layout.links.len() as u64)
    );
    let mut amounts = [0u64; RELATIONS.len()];
    for link in &layout.links {
        if focus.is_none() || is_around(link) {
            amounts[link.relation as usize] += 1;
        }
    }
    let mut legend: Vec<usize> = (0..RELATIONS.len()).filter(|i| amounts[*i] > 0).collect();
    legend.sort_by_key(|index| std::cmp::Reverse(amounts[*index]));

    let legend_lines: Vec<String> = legend
        .iter()
        .map(|index| format!("{} {}", RELATIONS[*index].1, count(amounts[*index])))
        .collect();
    let spacing = LINE + 12;
    let legend_width = legend_lines
        .iter()
        .map(|line| text_width(line, SCALE) + LINE + 12)
        .chain([text_width(&title, SCALE)])
        .max()
        .unwrap_or(0);
    let legend_box = [
        margin - 20,
        margin - 20,
        legend_width + 40,
        spacing * (legend.len() as i32 + 1) + 40,
    ];

    // the graph gets what's next to the legend
    let left = (legend_box[0] + legend_box[2]) as f32;
    let room = WIDTH as f32 - left;
    const PADDING: f32 = 0.03;
    let zoom =
        (room / (max[0] - min[0])).min(HEIGHT as f32 / (max[1] - min[1])) * (1.0 - 2.0 * PADDING);
    let place = |[x, y]: Position| {
        [
            left + room / 2.0 + (x - (min[0] + max[0]) / 2.0) * zoom,
            // up is up, like in the app
            HEIGHT as f32 / 2.0 - (y - (min[1] + max[1]) / 2.0) * zoom,
        ]
    };

    let mut canvas = Canvas::new(WIDTH, HEIGHT);
    let color_of = |relation: u8| RELATIONS[relation as usize].2.map(|c| c as f32 / 255.0);
    for highlighted in [false, true] {
        for link in &layout.links {
            if is_around(link) != highlighted {
                continue;
            }
            let (width, alpha) = match (focus.is_some(), highlighted) {
                (true, true) => (LINK_WIDTH * 2.0, 1.0),
                (true, false) => (LINK_WIDTH, 0.05),
                _ => (LINK_WIDTH, LINK_OPACITY),
            };
            let from = place(layout.positions[link.source as usize]);
            let to = place(layout.positions[link.target as usize]);
            let length = ((to[0] - from[0]).powi(2) + (to[1] - from[1]).powi(2)).sqrt();
            let fade = if highlighted {
                1.0
            } else {
                ((LINK_FADE.1 - length) / (LINK_FADE.1 - LINK_FADE.0)).clamp(MIN_LINK_FADE, 1.0)
            };
            canvas.line(
                from,
                to,
                (width * zoom).min(MAX_LINK_WIDTH),
                color_of(link.relation),
                alpha * fade,
            );
        }
    }
    for (index, position) in layout.positions.iter().enumerate() {
        let (color, alpha) = match focus {
            Some(focus) if focus as usize == index => (1.0, 1.0),
            Some(_) if !near[index] => (0.6, 0.15),
            _ => (0.6, 1.0),
        };
        canvas.point(
            place(*position),
            (POINT_SIZE * zoom).min(MAX_POINT_SIZE),
            [color; 3],
            alpha,
        );
    }

    // the most connected ones get a name
    let mut hubs: Vec<usize> = (0..amount)
        .filter(|index| near[*index] && layout.degrees[*index] > 0)
        .collect();
    hubs.sort_by_key(|index| {
        let is_focus = focus == Some(*index as u32);
        (!is_focus, std::cmp::Reverse(layout.degrees[*index]))
    });
    hubs.truncate(MAX_LABELS);
    let mut taken: Vec<[i32; 4]> = vec![legend_box];
    for index in &hubs {
        let name = shorten(
            &describe(&run.types, &run.insights.names, index + 1)
                .replace(['\n', '\r'], " ")
                .replace('…', "..."),
            32,
        );
        let [x, y] = place(layout.positions[*index]);
        let width = text_width(&name, SCALE) + 16;
        let height = LINE + 16;
        // next to it, or else the closest place that's free
        let free = (0..=2 * MAX_LABELS as i32)
            .flat_map(|step| {
                let row = (step + 1) / 2 * if step % 2 == 0 { 1 } else { -1 };
                let gap = if row == 0 { 12 } else { 40 };
                [x as i32 + gap, x as i32 - gap - width].map(|left| {
                    [
                        left,
                        y as i32 - height / 2 + row * (height + 4),
                        width,
                        height,
                    ]
                })
            })
            .find(|area| {
                let is_inside = area[0] >= 0
                    && area[1] >= 0
                    && area[0] + width <= WIDTH as i32
                    && area[1] + height <= HEIGHT as i32;
                is_inside
                    && !taken.iter().any(|other| {
                        area[0] < other[0] + other[2]
                            && other[0] < area[0] + area[2]
                            && area[1] < other[1] + other[3]
                            && other[1] < area[1] + area[3]
                    })
            });
        let Some(area) = free else {
            continue;
        };
        taken.push(area);
        let side = if area[0] > x as i32 {
            area[0]
        } else {
            area[0] + width
        };
        let end = [side as f32, (area[1] + height / 2) as f32];
        canvas.line([x, y], end, 2.0, [1.0; 3], 0.7);
        canvas.point([x, y], 12.0, [1.0; 3], 1.0);
        canvas.rectangle(area, BACKGROUND, 0.75);
        canvas.text(area[0] + 8, area[1] + 8, SCALE, [1.0; 3], &name);
    }
    canvas.rectangle(legend_box, BACKGROUND, 0.8);
    canvas.text(margin, margin, SCALE, [1.0; 3], &title);
    for (line, (index, text)) in legend.iter().zip(&legend_lines).enumerate() {
        let y = margin + spacing * (line as i32 + 1);
        canvas.rectangle([margin, y, LINE, LINE], color_of(*index as u8), 1.0);
        canvas.text(margin + LINE + 12, y, SCALE, [0.8; 3], text);
    }

    let mut description = format!(
        "# Type graph of benchmark {}\n\n{title}. Every dot is a type and every line is one type that refers to another, like in the app. It's what it looks like after {:.0} seconds in the app.{}\n\nColors of the lines:\n",
        run.number,
        layout.settled,
        if layout.settled < layout.seconds as f32 {
            " It's a very large graph, so there was no time to let it settle for longer."
        } else {
            ""
        }
    );
    for index in &legend {
        let (_, name, [r, g, b]) = &RELATIONS[*index];
        let _ = writeln!(
            description,
            "- #{r:02x}{g:02x}{b:02x} {name}: {}",
            count(amounts[*index])
        );
    }
    let _ = writeln!(
        description,
        "\n{}",
        match focus {
            Some(_) => "The type that it's about, and the most connected ones around it:",
            None =>
                "The most connected types (the ones with a name in the image, if there was room):",
        }
    );
    for index in &hubs {
        let _ = writeln!(
            description,
            "- {} links: {}",
            count(layout.degrees[*index] as u64),
            describe_with_place(run, index + 1, paths)
        );
    }
    Ok(Picture {
        large: canvas.png()?,
        small: canvas.halve().png()?,
        description,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `unions[i]` are the members of the type with the id `i`
    fn types(unions: &[&[usize]]) -> Vec<ResolvedType> {
        unions
            .iter()
            .enumerate()
            .map(|(id, members)| {
                serde_json::from_value(serde_json::json!({
                    "id": id,
                    "recursionId": id,
                    "flags": ["Union"],
                    "unionTypes": members,
                }))
                .unwrap()
            })
            .collect()
    }

    fn distance(layout: &Layout, a: usize, b: usize) -> f32 {
        let ([ax, ay], [bx, by]) = (layout.positions[a - 1], layout.positions[b - 1]);
        ((ax - bx).powi(2) + (ay - by).powi(2)).sqrt()
    }

    #[test]
    fn keeps_what_is_connected_together() {
        // 1 and 5 have members, 9 is on its own, and 99 doesn't exist
        let types = types(&[
            &[],
            &[2, 3, 4],
            &[],
            &[],
            &[],
            &[6, 7, 8, 99],
            &[],
            &[],
            &[],
            &[],
        ]);
        let layout = Layout::new(&types, None);
        assert_eq!(layout.positions.len(), 9);
        assert_eq!(layout.links.len(), 6);
        assert_eq!(layout.settled, 10.0);
        for (member, own, other) in [(2, 1, 5), (4, 1, 5), (6, 5, 1), (8, 5, 1)] {
            let near = distance(&layout, member, own);
            // as long as a link is, and a bit more because they push each other away
            assert!((8.0..25.0).contains(&near), "{near}");
            assert!(distance(&layout, member, other) > near);
        }
        assert_eq!(layout.positions, Layout::new(&types, None).positions);
    }

    #[test]
    fn survives_unusual_graphs() {
        assert!(Layout::new(&[], None).positions.is_empty());
        assert_eq!(Layout::new(&types(&[&[]]), None).positions.len(), 0);
        // refers to itself
        let layout = Layout::new(&types(&[&[], &[1]]), Some(1));
        assert!(layout.positions[0].iter().all(|axis| axis.is_finite()));
    }

    #[test]
    fn pushes_like_every_point_would() {
        let positions: Vec<Position> = (0..2_000)
            .map(|i| {
                let angle = i as f32 * 2.4;
                let radius = (i as f32).sqrt() * 5.0;
                [angle.cos() * radius, angle.sin() * radius]
            })
            .collect();
        let mut tree = Tree::default();
        tree.rebuild(&positions);
        for index in (0..positions.len()).step_by(97) {
            let [px, py] = tree.points[index];
            let mut expected = [0.0, 0.0];
            for (other, [x, y]) in tree.points.iter().enumerate() {
                if other != index {
                    let (x, y) = (px - x, py - y);
                    let squared = x * x + y * y;
                    expected[0] += x / squared;
                    expected[1] += y / squared;
                }
            }
            let [x, y] = tree.push(index, 1.0, f32::INFINITY);
            let off = ((x - expected[0]).powi(2) + (y - expected[1]).powi(2)).sqrt();
            assert!(off < 0.5, "{off} of {expected:?}");
        }
    }

    #[test]
    fn draws_lines_that_are_partly_outside() {
        let mut canvas = Canvas::new(10, 10);
        canvas.line([-1e6, 5.0], [1e6, 5.0], 1.0, [1.0; 3], 1.0);
        canvas.line([-50.0, -5.0], [50.0, -5.0], 1.0, [1.0; 3], 1.0);
        let is_white = |x: usize, y: usize| canvas.pixels[y * 10 + x] == [1.0; 3];
        assert!((0..10).all(|x| is_white(x, 5)));
        assert!((0..10).all(|x| !is_white(x, 4) && !is_white(x, 0)));
    }
}
