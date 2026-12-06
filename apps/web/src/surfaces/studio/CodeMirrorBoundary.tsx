import { Component, type ReactNode } from 'react';

// Catches lazy CodeMirror chunk load failure and falls back cleanly.
export class CodeMirrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    // Advisory only: fallback textarea preserves editing.
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
