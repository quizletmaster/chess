import type { DetailedHTMLProps, HTMLAttributes } from 'react';

// Custom elements provided by the Claude artifact runtime (artifact build only).
type ClaudeElement = DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement>;

declare module 'react' {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      'claude-people': ClaudeElement;
      'claude-comment': ClaudeElement;
      'claude-share': ClaudeElement;
    }
  }
}
