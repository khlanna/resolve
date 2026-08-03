import { HealthController } from './health.controller';

describe('HealthController', () => {
  it('returns service name, version and uptime', () => {
    const controller = new HealthController();
    const result = controller.check();

    expect(result.service).toBe('resolve');
    expect(result.version).toBe('0.1.0');
    expect(typeof result.uptime).toBe('number');
    expect(result.uptime).toBeGreaterThanOrEqual(0);
  });
});
