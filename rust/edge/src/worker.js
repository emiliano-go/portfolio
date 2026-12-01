// Fronts the Rust container with one Worker, so a single container answers every
// request and Cloudflare handles TLS, routing and the edge.
import { Container } from '@cloudflare/containers';

export class PortfolioSite extends Container {
  defaultPort = 80;      // the image listens on 80 (PORT=80)
  sleepAfter = '15m';    // stop the container after a quiet spell
}

export default {
  async fetch(request, env) {
    const container = env.SITE.getByName('emiliano-go');
    return container.fetch(request);
  },
};
