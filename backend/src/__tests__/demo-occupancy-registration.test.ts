import { describe, it, expect } from '@jest/globals';
import fs from 'fs';
import path from 'path';

/**
 * DemoOccupancyJob invents occupancy, which is right for the App Store demo
 * hotel and wrong for every real one. It must be registered only when
 * DEMO_OCCUPANCY_HOTEL_ID is set (demo-occupancy-job.ts), so a deploy without
 * that variable runs no such job at all. A source assertion: the guard is in
 * the worker's boot wiring, which no unit of the job itself exercises.
 */
const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.ts'), 'utf8');

describe('demo occupancy job registration', () => {
  it('is registered only inside an `if (env.DEMO_OCCUPANCY_HOTEL_ID)` guard', () => {
    const guard = worker.indexOf('if (env.DEMO_OCCUPANCY_HOTEL_ID)');
    const reg = worker.indexOf('new DemoOccupancyJob(');
    expect(guard).toBeGreaterThan(-1);
    expect(reg).toBeGreaterThan(guard);
    // Exactly one construction, and it is the guarded one.
    expect(worker.split('new DemoOccupancyJob(').length - 1).toBe(1);
  });
});
