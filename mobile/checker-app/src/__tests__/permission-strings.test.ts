import fs from 'fs';
import path from 'path';

/**
 * APPLE-7/9/12 (App Review, 5.1.1): the iOS permission prompts must say what
 * the app does with each permission, and must not carry keys for permissions
 * the app never uses. The strings are read from app.json because that is what
 * expo prebuild turns into Info.plist.
 */
const app = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'app.json'), 'utf8')).expo;
const infoPlist = app.ios.infoPlist as Record<string, string>;
const plugins = app.plugins as unknown[];
const pluginOptions = (name: string): Record<string, unknown> => {
  const entry = plugins.find((p) => Array.isArray(p) && p[0] === name) as [string, Record<string, unknown>] | undefined;
  if (!entry) throw new Error(`plugin ${name} not listed`);
  return entry[1];
};

describe('checker-app permission strings', () => {
  it('camera and photo library cover both the document upload and the room inspection photo', () => {
    const picker = pluginOptions('expo-image-picker');
    for (const key of ['cameraPermission', 'photosPermission']) {
      const text = String(picker[key]);
      expect(text).toMatch(/document/);
      expect(text).toMatch(/room inspection/);
      expect(text).not.toMatch(/photo evidence to a room inspection/);
    }
  });

  it('speech says it is only on tap and that Apple may process it', () => {
    const text = infoPlist.NSSpeechRecognitionUsageDescription;
    expect(text).toMatch(/tap the microphone/);
    expect(text).toMatch(/Apple/);
    expect(text).not.toMatch(/without typing/);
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

  it('does not request Always location or Face ID, which the app never uses', () => {
    const location = pluginOptions('expo-location');
    expect(location.locationAlwaysPermission).toBe(false);
    expect(location.locationAlwaysAndWhenInUsePermission).toBe(false);
    expect(pluginOptions('expo-secure-store').faceIDPermission).toBe(false);
  });
});
