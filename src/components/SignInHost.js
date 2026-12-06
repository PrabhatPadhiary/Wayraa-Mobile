import React, { useEffect, useState } from 'react';
import SignInSheet from './SignInSheet';

/**
 * Sign in on a sheet over whatever page you're on, from anywhere: a guest
 * liking a story, saving a place, opening Favourites. One sheet for the
 * whole app (mounted once in App.js), so no page leaves for the Welcome
 * screen and comes back.
 *
 *   showSignIn({ title, subtitle, onSignedIn })
 *
 * The page you were on stays as it was; pages that follow the account
 * (useAuth) refresh themselves once you're in. `onSignedIn` is for finishing
 * what was asked for (the like, the save).
 *
 * @param {object} [opts]
 * @param {string} [opts.title]
 * @param {string} [opts.subtitle]
 * @param {(user) => void} [opts.onSignedIn]
 * @param {boolean} [opts.afterClose]  another sheet is closing first: wait for it
 */
let host = null;
let pending = null;

const DEFAULTS = {
  title: 'Sign in to Wayraa',
  subtitle: 'Create a free account or sign in. Your trips, saved places and stories follow you to every device.',
};
// A sheet sliding away (or a dialog fading) before this one comes up.
const AFTER_CLOSE_MS = 350;

export function showSignIn(opts = {}) {
  const open = () => {
    const request = { ...DEFAULTS, ...opts, id: Date.now() };
    if (host) host(request);
    else pending = request;
  };
  if (opts.afterClose) setTimeout(open, AFTER_CLOSE_MS);
  else open();
}

export function SignInHost() {
  const [request, setRequest] = useState(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    host = (r) => { setRequest(r); setVisible(true); };
    if (pending) { host(pending); pending = null; }
    return () => { host = null; };
  }, []);

  return (
    <SignInSheet
      visible={visible}
      onClose={() => setVisible(false)}
      onSignedIn={(user) => {
        setVisible(false);
        const done = request?.onSignedIn;
        // Once the sheet is away, finish what was asked for.
        if (done) setTimeout(() => done(user), AFTER_CLOSE_MS);
      }}
      title={request?.title || DEFAULTS.title}
      subtitle={request?.subtitle || DEFAULTS.subtitle}
      preview={request?.preview}
    />
  );
}
