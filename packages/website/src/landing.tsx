import { Footer, Header } from "./layout";
import { Agents } from "./sections/agents";
import { App } from "./sections/app";
import { Awards } from "./sections/awards";
import { BlackBox } from "./sections/black-box";
import { Ci } from "./sections/ci";
import { Cli } from "./sections/cli";
import { End } from "./sections/end";
import { Hero } from "./sections/hero";
import { Why } from "./sections/why";

export const Landing = () => (
  <>
    <Header />
    <main>
      <Hero />
      <App />
      <Agents />
      <BlackBox />
      <Ci />
      <Cli />
      <Awards />
      <Why />
      <End />
    </main>
    <Footer />
  </>
);
