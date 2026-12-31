//! What's different from the baseline

use crate::{
    results::{Checked, Hit, Results},
    thresholds::Thresholds,
};
use std::{collections::BTreeMap, str::FromStr};
use typeslayer_core::mcp::{bench::Metrics, report::count};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Metric {
    Instantiations,
    Types,
    Memory,
    CheckTime,
}

impl Metric {
    pub const ALL: [Self; 4] = [
        Self::Instantiations,
        Self::Types,
        Self::Memory,
        Self::CheckTime,
    ];

    /// How it's called on the command line and in `typeslayer.toml`
    pub fn argument(self) -> &'static str {
        match self {
            Self::Instantiations => "instantiations",
            Self::Types => "types",
            Self::Memory => "memory",
            Self::CheckTime => "check-time",
        }
    }

    pub fn title(self) -> &'static str {
        match self {
            Self::Instantiations => "Instantiations",
            Self::Types => "Types",
            Self::Memory => "Memory",
            Self::CheckTime => "Check time",
        }
    }

    pub fn of(self, metrics: &Metrics) -> f64 {
        match self {
            Self::Instantiations => metrics.instantiations as f64,
            Self::Types => metrics.types as f64,
            Self::Memory => metrics.memory_kb as f64,
            Self::CheckTime => metrics.check,
        }
    }

    /// For [`Max`], in a sentence
    pub fn unit(self) -> &'static str {
        match self {
            Self::Instantiations | Self::Types => "",
            Self::Memory => " of MB",
            Self::CheckTime => " of seconds",
        }
    }

    pub fn show(self, value: f64) -> String {
        match self {
            Self::Instantiations | Self::Types => count(value as u64),
            Self::Memory => format!("{:.0} MB", value / 1024.0),
            Self::CheckTime => format!("{value:.2} s"),
        }
    }

    /// An increase of less than this doesn't matter, no matter how many percent it is. A tiny project can double.
    fn negligible(self) -> f64 {
        match self {
            Self::Instantiations | Self::Types => 1_000.0,
            Self::Memory => 10.0 * 1024.0,
            Self::CheckTime => 0.1,
        }
    }
}

impl FromStr for Metric {
    type Err = String;

    fn from_str(text: &str) -> Result<Self, String> {
        Self::ALL
            .into_iter()
            .find(|metric| metric.argument() == text)
            .ok_or_else(|| {
                let names = Self::ALL.map(Self::argument).join(", ");
                format!("There's no `{text}`, only {names}")
            })
    }
}

/// The most that something can be, no matter what it was before
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Max {
    pub metric: Metric,
    /// In the unit that people use: MB, or seconds
    pub amount: f64,
}

impl Max {
    /// In the same unit as [`Metric::of`]
    pub fn value(self) -> f64 {
        match self.metric {
            Metric::Memory => self.amount * 1024.0,
            _ => self.amount,
        }
    }
}

impl FromStr for Max {
    type Err = String;

    /// Like `instantiations=5000000`
    fn from_str(text: &str) -> Result<Self, String> {
        let (metric, amount) = text
            .split_once('=')
            .ok_or_else(|| format!("`{text}` isn't like `instantiations=5000000`"))?;
        let metric: Metric = metric.parse()?;
        let amount = amount
            .replace('_', "")
            .parse::<f64>()
            .ok()
            .filter(|amount| amount.is_finite() && *amount >= 0.0)
            .ok_or_else(|| format!("`{amount}` isn't a number{}", metric.unit()))?;
        Ok(Self { metric, amount })
    }
}

/// What's fine if nobody said anything else. These two are always the same for the same code. The others depend on the
/// computer.
pub const MAX_INCREASE: [MaxIncrease; 2] = [
    MaxIncrease {
        metric: Metric::Instantiations,
        percent: 10.0,
    },
    MaxIncrease {
        metric: Metric::Types,
        percent: 10.0,
    },
];

/// How much more is still fine, in percent
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MaxIncrease {
    pub metric: Metric,
    pub percent: f64,
}

pub fn parse_percent(text: &str) -> Result<f64, String> {
    text.trim_end_matches('%')
        .parse::<f64>()
        .ok()
        .filter(|percent| percent.is_finite() && *percent >= 0.0)
        .ok_or_else(|| format!("`{text}` isn't a percentage, like `10` or `10%`"))
}

impl FromStr for MaxIncrease {
    type Err = String;

    /// `10%`, or `types=10%`
    fn from_str(text: &str) -> Result<Self, String> {
        let (metric, percent) = text
            .split_once('=')
            .unwrap_or((Metric::Instantiations.argument(), text));
        let metric = metric.parse()?;
        Ok(Self {
            metric,
            percent: parse_percent(percent)?,
        })
    }
}

#[derive(Debug, Clone)]
pub struct Change {
    pub metric: Metric,
    pub before: f64,
    pub after: f64,
    /// The most that it could be, if it's more than that
    pub exceeded: Option<f64>,
}

impl Change {
    /// `None` if there was nothing before
    pub fn percent(&self) -> Option<f64> {
        (self.before > 0.0).then(|| (self.after / self.before - 1.0) * 100.0)
    }

    /// So much that somebody would notice
    fn is_more(&self) -> bool {
        self.after > self.before && !self.is_negligible()
    }

    fn is_negligible(&self) -> bool {
        (self.after - self.before).abs() < self.metric.negligible()
    }

    /// Like `+35%`
    pub fn describe(&self) -> String {
        match self.percent() {
            _ if self.before == self.after => "the same".to_string(),
            None => "new".to_string(),
            Some(percent) if percent.abs() < 0.1 => "almost the same".to_string(),
            Some(percent) if percent.abs() < 10.0 => format!("{percent:+.1}%"),
            Some(percent) => format!("{percent:+.0}%"),
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct TooMuch {
    pub metric: Metric,
    pub value: f64,
    pub max: f64,
}

impl TooMuch {
    /// What the setting has to be so that this is fine, in the unit that people use
    pub fn enough(&self) -> String {
        match self.metric {
            Metric::Memory => format!("{}", (self.value / 1024.0).ceil()),
            _ => format!("{}", self.value.ceil()),
        }
    }
}

/// A project, and what it was in the baseline
#[derive(Debug, Default)]
pub struct Comparison {
    /// Whether the project was in the baseline
    pub is_known: bool,
    /// In the order of [`Metric::ALL`]
    pub changes: Vec<Change>,
    /// The limits that aren't hit anymore
    pub resolved: Vec<Hit>,
    /// What's more than it can ever be
    pub too_much: Vec<TooMuch>,
    /// Where there are more or fewer types from than before, with the largest differences first
    pub origins: Vec<(String, i64)>,
}

impl Comparison {
    pub fn change(&self, metric: Metric) -> Option<&Change> {
        self.changes.iter().find(|change| change.metric == metric)
    }

    pub fn exceeds(&self) -> bool {
        !self.too_much.is_empty() || self.changes.iter().any(|change| change.exceeded.is_some())
    }

    /// Whether the numbers that don't vary by themselves changed by at least this much
    pub fn changed_by(&self, percent: f64) -> bool {
        [Metric::Instantiations, Metric::Types]
            .into_iter()
            .filter_map(|metric| self.change(metric))
            .any(|change| {
                !change.is_negligible() && change.percent().is_none_or(|p| p.abs() >= percent)
            })
    }
}

/// Lines move, so it's only the same place if nothing is left that's closer.
fn mark_new(now: &mut [Hit], before: &[Hit]) -> Vec<Hit> {
    let mut left: BTreeMap<(String, Option<String>), Vec<&Hit>> = BTreeMap::new();
    for hit in before {
        left.entry((hit.limit.clone(), hit.path.clone()))
            .or_default()
            .push(hit);
    }
    for is_exact in [true, false] {
        for hit in now.iter_mut().filter(|hit| hit.new != Some(false)) {
            let place = (hit.limit.clone(), hit.path.clone());
            let position = left.get(&place).and_then(|candidates| {
                candidates
                    .iter()
                    .position(|other| !is_exact || other.line == hit.line)
            });
            hit.new = Some(position.is_none());
            if let (Some(position), Some(candidates)) = (position, left.get_mut(&place)) {
                candidates.remove(position);
            }
        }
    }
    left.into_values().flatten().cloned().collect()
}

/// Also finds out which of the limits are new, and which of them fail
pub fn compare(
    now: &mut Checked,
    baseline: Option<&Results>,
    thresholds: &Thresholds,
) -> Comparison {
    let before = baseline.and_then(|baseline| baseline.of(now.tsconfig.as_deref()));
    let mut comparison = match (baseline, before) {
        (None, _) => Comparison::default(),
        (_, None) => {
            for hit in &mut now.limits {
                hit.new = Some(true);
            }
            Comparison::default()
        }
        (_, Some(before)) => compare_with(now, before, thresholds),
    };
    if thresholds.only_new {
        for hit in &mut now.limits {
            hit.fails &= hit.new == Some(true);
        }
    }
    for max in &thresholds.max {
        let Some(metrics) = &now.metrics else {
            continue;
        };
        let (metric, value) = (max.metric, max.metric.of(metrics));
        // it was too much already
        let is_old = thresholds.only_new
            && comparison
                .change(metric)
                .is_some_and(|change| change.before > max.value() && !change.is_more());
        if value > max.value() && !is_old {
            comparison.too_much.push(TooMuch {
                metric,
                value,
                max: max.value(),
            });
        }
    }
    comparison
}

fn compare_with(now: &mut Checked, before: &Checked, thresholds: &Thresholds) -> Comparison {
    let resolved = mark_new(&mut now.limits, &before.limits)
        .into_iter()
        .filter(|hit| !hit.allowed)
        .collect();

    let mut changes = Vec::new();
    if let (Some(before), Some(now)) = (&before.metrics, &now.metrics) {
        for metric in Metric::ALL {
            let mut change = Change {
                metric,
                before: metric.of(before),
                after: metric.of(now),
                exceeded: None,
            };
            let max = &thresholds.max_increase;
            change.exceeded = max
                .iter()
                .find(|max| max.metric == metric)
                .map(|max| max.percent)
                .filter(|max| !change.is_negligible() && change.percent().is_none_or(|p| p > *max));
            changes.push(change);
        }
    }

    let mut origins: BTreeMap<&str, i64> = BTreeMap::new();
    if !before.types_by_origin.is_empty() {
        for (origin, types) in &now.types_by_origin {
            *origins.entry(origin).or_default() += *types as i64;
        }
        for (origin, types) in &before.types_by_origin {
            *origins.entry(origin).or_default() -= *types as i64;
        }
    }
    let mut origins: Vec<(String, i64)> = origins
        .into_iter()
        .filter(|(_, difference)| *difference != 0)
        .map(|(origin, difference)| (origin.to_string(), difference))
        .collect();
    origins.sort_by_key(|(_, difference)| -difference.abs());

    Comparison {
        is_known: true,
        changes,
        resolved,
        too_much: Vec::new(),
        origins,
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;

    pub fn hit(limit: &str, path: &str, line: usize) -> Hit {
        Hit {
            limit: limit.to_string(),
            path: Some(path.to_string()),
            line: Some(line),
            character: Some(1),
            candidates: Vec::new(),
            times: 1,
            allowed: false,
            new: None,
            fails: true,
            details: serde_json::from_str(r#"{ "size": 1000000, "sourceId": 3 }"#).unwrap(),
        }
    }

    pub fn checked(instantiations: u64, limits: Vec<Hit>) -> Checked {
        Checked {
            tsconfig: Some("tsconfig.json".to_string()),
            type_errors: Some(0),
            metrics: Some(Metrics {
                files: 10,
                types: 20_000,
                instantiations,
                memory_kb: 100 * 1024,
                check: 2.0,
                ..Metrics::default()
            }),
            limits,
            types_by_origin: BTreeMap::from([
                ("src/a.ts".to_string(), instantiations / 100),
                ("zod".to_string(), 500),
            ]),
            ..Checked::default()
        }
    }

    #[test]
    fn reads_the_most_it_can_increase() {
        let parse = |text: &str| text.parse::<MaxIncrease>();
        assert_eq!(
            parse("10%"),
            Ok(MaxIncrease {
                metric: Metric::Instantiations,
                percent: 10.0
            })
        );
        assert_eq!(
            parse("check-time=2.5"),
            Ok(MaxIncrease {
                metric: Metric::CheckTime,
                percent: 2.5
            })
        );
        assert!(parse("files=1").unwrap_err().contains("only inst"));
        for wrong in ["", "ten", "-1", "types=", "inf"] {
            assert!(parse(wrong).is_err(), "{wrong}");
        }
    }

    #[test]
    fn a_limit_that_moved_is_not_new() {
        let before = [
            hit("a", "src/a.ts", 10),
            hit("a", "src/a.ts", 20),
            hit("b", "src/a.ts", 10),
        ];
        let mut now = [
            hit("a", "src/a.ts", 5),
            hit("a", "src/a.ts", 20),
            hit("a", "src/a.ts", 13),
            hit("a", "src/b.ts", 10),
        ];
        let resolved = mark_new(&mut now, &before);
        let new: Vec<_> = now.iter().map(|hit| hit.new.unwrap()).collect();
        assert_eq!(new, [false, false, true, true]);
        assert_eq!(resolved.len(), 1);
        assert_eq!(resolved[0].limit, "b");
    }

    #[test]
    fn finds_what_increased_too_much() {
        let mut thresholds = Thresholds::default();
        thresholds.set_max_increase("types=0".parse().unwrap());
        let baseline = Results::new(vec![checked(100_000, vec![])]);
        let compared = |instantiations| {
            compare(
                &mut checked(instantiations, vec![]),
                Some(&baseline),
                &thresholds,
            )
        };
        let more = compared(120_000);
        assert!(more.exceeds());
        assert_eq!(
            more.change(Metric::Instantiations).unwrap().describe(),
            "+20%"
        );
        assert_eq!(more.change(Metric::Types).unwrap().describe(), "the same");
        assert_eq!(more.origins, [("src/a.ts".to_string(), 200)]);
        assert!(!compared(109_000).exceeds());
        assert!(compared(109_000).changed_by(5.0));
        assert!(!compared(101_000).changed_by(5.0));
        assert!(compared(50_000).changed_by(5.0));
        assert!(!compared(50_000).exceeds());
        // that's 90%, but nobody would notice
        let tiny = Results::new(vec![checked(1_000, vec![])]);
        assert!(!compare(&mut checked(1_900, vec![]), Some(&tiny), &thresholds).exceeds());
    }

    #[test]
    fn finds_what_is_too_much() {
        let baseline = Results::new(vec![checked(200_000, vec![])]);
        let mut thresholds = Thresholds::default();
        thresholds.set_max("instantiations=150_000".parse().unwrap());
        thresholds.set_max("memory=100".parse().unwrap());
        let too_much = |instantiations, baseline, thresholds: &Thresholds| {
            let comparison = compare(&mut checked(instantiations, vec![]), baseline, thresholds);
            let metrics = comparison.too_much.iter();
            metrics.map(|too_much| too_much.metric).collect::<Vec<_>>()
        };
        assert_eq!(
            too_much(151_000, None, &thresholds),
            [Metric::Instantiations]
        );
        assert!(too_much(150_000, None, &thresholds).is_empty());
        // it was before, and this didn't make it worse
        assert!(too_much(200_100, Some(&baseline), &thresholds).is_empty());
        assert!(!too_much(202_000, Some(&baseline), &thresholds).is_empty());
        thresholds.only_new = false;
        assert!(!too_much(200_000, Some(&baseline), &thresholds).is_empty());
        for wrong in ["5", "types", "types=many", "files=1"] {
            assert!(wrong.parse::<Max>().is_err(), "{wrong}");
        }
    }

    #[test]
    fn everything_is_new_in_a_new_project() {
        let mut now = checked(1, vec![hit("a", "src/a.ts", 1)]);
        let comparison = compare(
            &mut now,
            Some(&Results::new(vec![])),
            &Thresholds::default(),
        );
        assert!(!comparison.is_known);
        assert_eq!(now.limits[0].new, Some(true));
    }
}
