import { Component } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';

// Without this, any uncaught error anywhere in the tree (a bad response from
// the test file's own JS, a network hiccup fetching the audio, etc.) took
// down the whole React app to a blank white screen with no way back except a
// manual hard refresh — which looked like "the site crashed". This catches
// that, shows a plain message, and offers a reload button. It intentionally
// reassures the student that their answers/timer/audio position are saved
// (see TestRunner's draft/timer/audio-position persistence) so reloading is
// safe rather than something to be afraid of.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    // eslint-disable-next-line no-console
    console.error('Uncaught error in app tree:', error, info);
  }

  render() {
    if (this.state.hasError) {
      // The reassurance about saved answers only applies inside a test.
      const inTest = /^\/practice\/[^/]+\/[^/]+/.test(window.location.pathname);
      return (
        <div className="app-error" role="alert">
          <div className="auth-icon bad" style={{ margin: 0 }}><AlertTriangle size={24} strokeWidth={2} /></div>
          <h2>Something went wrong</h2>
          <p>
            {inTest
              ? "Your answers, timer, and audio progress are saved automatically, so it's safe to reload."
              : 'This page hit an unexpected problem. Reloading usually fixes it.'}
          </p>
          <button className="btn" onClick={() => window.location.reload()}>
            <RotateCw size={15} strokeWidth={2.2} /> Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
