import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, fireEvent, waitFor } from '@testing-library/react-native';

/**
 * ReworkPanel (owner 2026-12-14: rework inside the room screen). A photo is
 * required, and a double tap sends once (review 2026-12-14).
 */
const mockComplete = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('@/lib/api', () => ({
  api: {
    quality: {
      checkForRework: jest.fn(async () => ({ id: 'v1', current_round_number: 1, rework_notes: 'Mirror streaky' })),
      checkPhotos: jest.fn(async () => ({ photos: [], rework_rounds: [] })),
      completeRework: (...a: unknown[]) => mockComplete(...a),
    },
  },
}));
const mockPicker = { photos: [] as { uri: string; name: string }[], error: null, takePhoto: jest.fn(), pickFromLibrary: jest.fn(), removeAt: jest.fn(), reset: jest.fn() };
jest.mock('@/hooks/usePhotoPicker', () => ({ usePhotoPicker: () => mockPicker }));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ReworkPanel } = require('@/components/ReworkPanel');

beforeEach(() => {
  mockComplete.mockReset();
  mockPicker.photos = [];
});

describe('ReworkPanel', () => {
  it('shows the checker note and refuses Done without a photo', async () => {
    const onDone = jest.fn();
    const s = await render(<ReworkPanel id="rw1" onDone={onDone} />);
    expect(await s.findByText('Mirror streaky')).toBeTruthy();
    await fireEvent.press(s.getByText(/markDone|Done/));
    expect(mockComplete).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('sends once on a double tap', async () => {
    mockPicker.photos = [{ uri: 'file://a.jpg', name: 'a.jpg' }];
    let release: () => void = () => undefined;
    mockComplete.mockImplementation(() => new Promise((r) => { release = () => r({}); }));
    const onDone = jest.fn();
    const s = await render(<ReworkPanel id="rw1" onDone={onDone} />);
    const done = s.getByText(/markDone|Done/);
    fireEvent.press(done);
    fireEvent.press(done);
    release();
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(mockComplete).toHaveBeenCalledTimes(1);
  });
});
