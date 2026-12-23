import fs from 'fs';
import path from 'path';

/**
 * APPLE-8/9/12 (App Review, 5.1.1): the manager app has no location feature,
 * so it must not ask for location, and its prompts must not carry keys for
 * permissions it never uses. Read from app.json, which prebuild turns into
 * Info.plist.
 */
const app = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'app.json'), 'utf8')).expo;
const infoPlist = app.ios.infoPlist as Record<string, string>;
const plugins = app.plugins as unknown[];
const pluginNames = plugins.map((p) => (Array.isArray(p) ? p[0] : p));
const pluginOptions = (name: string): Record<string, unknown> => {
  const entry = plugins.find((p) => Array.isArray(p) && p[0] === name) as [string, Record<string, unknown>] | undefined;
  if (!entry) throw new Error(`plugin ${name} not listed`);
  return entry[1];
};

describe('manager-app permission strings', () => {
  // APPLE-8, verified 2026-12-23 with `npx expo config --type introspect`: this
  // test used to assert that expo-location was NOT listed, and the generated
  // plist still carried NSLocationAlways…, NSLocationWhenInUse… and
  // NSMotionUsageDescription with Expo's default "Allow … to access your
  // location" text. The package is still a dependency, and an installed
  // package's config plugin runs whether app.json lists it or not. Listing
  // it with every key set to false is what removes them.
  it('turns off every location key the installed expo-location plugin would add', () => {
    expect(pluginNames).toContain('expo-location');
    expect(pluginOptions('expo-location')).toEqual({
      locationWhenInUsePermission: false,
      locationAlwaysPermission: false,
      locationAlwaysAndWhenInUsePermission: false,
      motionUsagePermission: expect.any(String),
    });
    expect(Object.keys(infoPlist).filter((k) => k.startsWith('NSLocation'))).toEqual([]);
  });

  // 2026-12-24, App Store processing refused 1.0.6 (7) of all three apps with
  // ITMS-90683 "Missing purpose string … NSMotionUsageDescription". Batch 4
  // (APPLE-6/8) had set motionUsagePermission to false to drop Expo's default
  // "Allow … to access your motion" text, which removed the key altogether.
  // ExpoLocation links CMMotionActivityManager whether the app uses it or not,
  // and Apple's binary scan requires the key for that symbol alone. The build
  // uploads "successfully" and then never appears in TestFlight; the only
  // signal is an email to the uploader. So the key stays, with text that says
  // plainly the app never reads motion data and never asks.
  it('carries an honest motion purpose string, because ExpoLocation links CoreMotion (ITMS-90683)', () => {
    const text = pluginOptions('expo-location').motionUsagePermission;
    expect(typeof text).toBe('string');
    expect(String(text)).toMatch(/never reads motion/);
    expect(String(text)).toMatch(/never asks/);
    expect(String(text)).not.toMatch(/Allow \$\(PRODUCT_NAME\)/);
  });

  it('speech says it is only on tap and that Apple may process it', () => {
    const text = infoPlist.NSSpeechRecognitionUsageDescription;
    expect(text).toMatch(/tap the microphone/);
    expect(text).toMatch(/Apple/);
    expect(text).not.toMatch(/without typing/);
  });

  it('does not request Face ID, which the app never uses', () => {
    expect(pluginOptions('expo-secure-store').faceIDPermission).toBe(false);
  });
});
