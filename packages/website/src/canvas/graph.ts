/** A made up project, in which three types are what makes it slow */

export interface GraphNode {
  x: number;
  y: number;
  speedX: number;
  speedY: number;
  radius: number;
  /** only the ones to slay have one */
  name?: string;
  /** seconds of the check time that go away with it */
  cost: number;
  isGone: boolean;
}

interface GraphLink {
  from: GraphNode;
  to: GraphNode;
}

interface Particle {
  x: number;
  y: number;
  speedX: number;
  speedY: number;
  /** from 1 to 0 */
  life: number;
  size: number;
}

export const FASTEST = 9;

const BOSSES = [
  { name: "RouterOutput", cost: 11 },
  { name: "DeepPartial", cost: 6 },
  { name: "ThemeProps", cost: 4 },
];

export const SLOWEST = BOSSES.reduce((sum, { cost }) => sum + cost, FASTEST);

export class Graph {
  readonly nodes: GraphNode[] = [];
  links: GraphLink[] = [];
  particles: Particle[] = [];
  width: number;
  height: number;
  readonly #random: () => number;

  constructor(
    width: number,
    height: number,
    random: () => number = Math.random,
  ) {
    this.width = width;
    this.height = height;
    this.#random = random;

    const add = (radius: number, cost = 0, name?: string) => {
      const node: GraphNode = {
        x: width * (0.2 + random() * 0.6),
        y: height * (0.2 + random() * 0.6),
        speedX: 0,
        speedY: 0,
        radius,
        cost,
        isGone: false,
        ...(name ? { name } : {}),
      };
      this.nodes.push(node);
      return node;
    };

    const bosses = BOSSES.map(({ name, cost }) => add(8 + cost, cost, name));
    // fewer on a phone, where they wouldn't have the space
    const small = Math.round(Math.min(110, Math.max(45, width / 9)));
    for (let index = 0; index < small; index++) {
      const node = add(2 + random() * 3);
      // most of them hang on one of the bosses, and the larger that is, the more
      const pick = random() * (SLOWEST - FASTEST);
      const boss =
        pick < bosses[0].cost
          ? bosses[0]
          : pick < bosses[0].cost + bosses[1].cost
            ? bosses[1]
            : bosses[2];
      if (random() < 0.8) {
        this.links.push({ from: node, to: boss });
      }
      if (random() < 0.4) {
        const other =
          this.nodes[Math.floor(random() * (this.nodes.length - 1))];
        this.links.push({ from: node, to: other });
      }
    }
    for (let step = 0; step < 150; step++) {
      this.step();
    }
  }

  get bosses() {
    return this.nodes.filter(node => node.name && !node.isGone);
  }

  get seconds() {
    return this.bosses.reduce((sum, { cost }) => sum + cost, FASTEST);
  }

  /** The boss at this place. It's enough to be close, because fingers are thick. */
  bossAt(x: number, y: number, slack = 14) {
    return this.bosses.find(
      node => Math.hypot(node.x - x, node.y - y) <= node.radius + slack,
    );
  }

  slay(boss: GraphNode) {
    boss.isGone = true;
    // what hung on it flies away from it
    for (const { from, to } of this.links) {
      if (to === boss) {
        const distance = Math.hypot(from.x - boss.x, from.y - boss.y) || 1;
        from.speedX += ((from.x - boss.x) / distance) * 9;
        from.speedY += ((from.y - boss.y) / distance) * 9;
      }
    }
    this.links = this.links.filter(
      ({ from, to }) => from !== boss && to !== boss,
    );
    for (let index = 0; index < boss.radius * 9; index++) {
      const angle = this.#random() * Math.PI * 2;
      const speed = this.#random() * 7;
      this.particles.push({
        x: boss.x,
        y: boss.y,
        speedX: Math.cos(angle) * speed,
        speedY: Math.sin(angle) * speed - 3,
        life: 1,
        size: 2 + Math.floor(this.#random() * 5),
      });
    }
  }

  step() {
    const nodes = this.nodes.filter(node => !node.isGone);
    // so that they fill the space, no matter how large that is
    const strength = (this.width * this.height) / this.nodes.length / 14;
    for (const [index, a] of nodes.entries()) {
      for (let other = index + 1; other < nodes.length; other++) {
        const b = nodes[other];
        const x = a.x - b.x || this.#random() - 0.5;
        const y = a.y - b.y || this.#random() - 0.5;
        const squared = Math.max(100, x * x + y * y);
        // the large ones need more space
        const charge = (a.name ? 7 : 1) * (b.name ? 7 : 1);
        const force = (strength * charge) / (squared * Math.sqrt(squared));
        // and they don't get pushed around as much
        a.speedX += (x * force) / (a.name ? 7 : 1);
        a.speedY += (y * force) / (a.name ? 7 : 1);
        b.speedX -= (x * force) / (b.name ? 7 : 1);
        b.speedY -= (y * force) / (b.name ? 7 : 1);
      }
      a.speedX += (this.width / 2 - a.x) * (1.1 / this.width);
      a.speedY += (this.height / 2 - a.y) * (1.6 / this.height);
    }
    for (const { from, to } of this.links) {
      const x = to.x - from.x;
      const y = to.y - from.y;
      const distance = Math.hypot(x, y) || 1;
      const force = ((distance - (to.name ? 80 : 45)) / distance) * 0.012;
      const weight = to.name ? 0.05 : 1;
      from.speedX += x * force;
      from.speedY += y * force;
      to.speedX -= x * force * weight;
      to.speedY -= y * force * weight;
    }
    for (const node of nodes) {
      node.speedX *= 0.86;
      node.speedY *= 0.86;
      const margin = node.radius + 4;
      node.x = Math.min(
        this.width - margin,
        Math.max(margin, node.x + node.speedX),
      );
      node.y = Math.min(
        this.height - margin,
        Math.max(margin, node.y + node.speedY),
      );
    }

    for (const particle of this.particles) {
      particle.x += particle.speedX;
      particle.y += particle.speedY;
      particle.speedY += 0.25;
      particle.life -= 0.02;
    }
    this.particles = this.particles.filter(({ life }) => life > 0);
  }
}
