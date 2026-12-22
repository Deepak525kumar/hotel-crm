import fs from 'fs';
import path from 'path';
import { APP_NAME } from '@/constants/app-config';

/**
 * A6 (owner D4, 2026-12-20): the name under the icon and on the sign-in screen
 * matches the store listing. Until 1.0.6 the listing said "FHM Checker" while the
 * app said "Hotel CRM …", so App Review saw two names for one app.
 */
const app = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'app.json'), 'utf8')).expo;

describe('app name', () => {
  it('is the store name in app.json (the home-screen label) and in the app', () => {
    expect(app.name).toBe('FHM Checker');
    expect(APP_NAME).toBe('FHM Checker');
  });

  it('carries no trace of the old "Hotel CRM" name', () => {
    expect(JSON.stringify(app)).not.toMatch(/Hotel CRM/);
  });
});
