import { describe, it, expect } from '@jest/globals';
import { render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import LoginScreen from '@/app/(auth)/login';
import { Colors } from '@/constants/theme';

/**
 * UI-1 (2026-12-20 traversal; fixed 2026-12-23): "Sign In" was white text on
 * the near-white input surface, so the one primary action looked disabled.
 * It must be the filled primary button: theme primary background with the
 * theme's onPrimary text.
 */
// Walks the rendered children of one node; ReactTestInstance has no findAll.
function textNodes(node: any, out: any[] = []): any[] {
  if (node.type === 'Text' || (typeof node.type === 'function' && node.props?.children && node.type.displayName === 'Text')) out.push(node);
  for (const child of node.children ?? []) if (typeof child !== 'string') textNodes(child, out);
  return out;
}

describe('login Sign In button', () => {
  async function signInButton() {
    const { root } = await render(<LoginScreen />);
    // The label is the only Text whose own children are the sign-in string
    // from i18n; find the filled View that wraps it.
    const views = root!.queryAll((n: any) => {
      const bg = StyleSheet.flatten(n.props?.style)?.backgroundColor;
      return n.type === 'View' && (bg === Colors.light.primary || bg === Colors.dark.primary);
    });
    return views;
  }

  it('is painted with the theme primary colour', async () => {
    const views = await signInButton();
    expect(views.length).toBeGreaterThan(0);
  });

  it('has its label in onPrimary, readable on that fill', async () => {
    const views = await signInButton();
    const fill = StyleSheet.flatten(views[0].props.style).backgroundColor;
    const pair = fill === Colors.light.primary ? Colors.light : Colors.dark;
    const texts = textNodes(views[0]);
    expect(texts.length).toBeGreaterThan(0);
    const color = StyleSheet.flatten(texts[0].props.style)?.color;
    expect(color).toBe(pair.onPrimary);
  });
});
