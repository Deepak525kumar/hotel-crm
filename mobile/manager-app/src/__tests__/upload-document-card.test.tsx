import { render, screen } from '@testing-library/react-native';

import { UploadDocumentCard } from '@/components/documents/UploadDocumentCard';

/**
 * Found on the 2026-12-18 simulator walk-through of every manager screen: the
 * Documents upload card read "Take photo | Choose photo | Choose photo". The
 * third button opens the FILE picker (PDFs and scans) but reused the
 * `documents.choosePhoto` label, so a manager had two identical buttons that
 * did different things. The worker app's twin card was already right.
 */

jest.mock('@/hooks/useDocumentUpload', () => ({
  useDocumentUpload: () => ({
    pending: null,
    uploading: false,
    error: null,
    pickPhoto: jest.fn(),
    pickFile: jest.fn(),
    clearPending: jest.fn(),
    upload: jest.fn(),
  }),
}));

describe('UploadDocumentCard pick buttons', () => {
  it('labels the file picker "Choose file", not a second "Choose photo"', async () => {
    await render(<UploadDocumentCard workerId="w1" onUploaded={jest.fn()} />);
    expect(screen.getByText('Take photo')).toBeTruthy();
    expect(screen.getAllByText('Choose photo')).toHaveLength(1);
    expect(screen.getByText('Choose file')).toBeTruthy();
  });
});
