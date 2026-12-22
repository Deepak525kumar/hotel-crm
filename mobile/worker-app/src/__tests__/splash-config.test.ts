import fs from 'fs';
import path from 'path';

/**
 * APPLE-L1 (2026-12-20 App Review pass): a blank WHITE screen for 6-12 s on
 * a cold launch. The splash plugin carried its image only under `android`,
 * and expo-splash-screen's iOS config reads the top level (getIosSplashConfig
 * merges `ios` over it, never `android`), so the generated iOS launch screen
 * had no logo and fell back to systemBackgroundColor: white, the whole time
 * the JS bundle loaded. The image must reach iOS.
 */
const app = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'app.json'), 'utf8')).expo;
const splash = (app.plugins as unknown[]).find((p) => Array.isArray(p) && p[0] === 'expo-splash-screen') as [string, Record<string, unknown>];

describe('launch screen', () => {
  it('gives iOS an image and the brand background, not a blank white screen', () => {
    const props = splash[1];
    const ios = { ...props, ...((props.ios as Record<string, unknown>) ?? {}) };
    expect(ios.image).toBe('./assets/images/splash-icon.png');
    expect(String(ios.backgroundColor)).toMatch(/^#[0-9A-Fa-f]{6}$/);
    expect(String(ios.backgroundColor).toLowerCase()).not.toBe('#ffffff');
    expect(fs.existsSync(path.join(__dirname, '..', '..', 'assets', 'images', 'splash-icon.png'))).toBe(true);
  });
});
