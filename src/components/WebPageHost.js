import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, StatusBar, Linking } from 'react-native';
import { WebView } from 'react-native-webview';
import * as WebBrowser from 'expo-web-browser';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather, Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';

/**
 * One of Wayraa's own web pages (privacy, terms, guidelines, About) as a page
 * inside the app: our header with a back arrow and the title, the page below.
 * The website hides its own navbar and footer when it sees ?app=1, so it
 * reads like any other screen while the website stays the only copy.
 *
 *   openWebPage({ url: 'https://wayraa.com/privacy', title: 'Privacy policy' })
 *
 * Mounted once in App.js. Links to other Wayraa pages stay in the page;
 * anything else (another site, email) opens outside, where it belongs.
 */
const OWN_HOST = /^https:\/\/(www\.)?wayraa\.com(\/|$|\?|#)/i;
// The site's background, so there's no white flash while the page loads.
const PAGE_BG = '#FFFFFF';

let host = null;

/** Show it inside the app; the in-app browser if the page host isn't up. */
export function openWebPage({ url, title }) {
  if (host) {
    host({ url: withAppFlag(url), title, id: Date.now() });
    return;
  }
  WebBrowser.openBrowserAsync(url).catch(() => Linking.openURL(url).catch(() => {}));
}

function withAppFlag(url) {
  const [base, hash = ''] = url.split('#');
  if (/[?&]app=1(&|$)/.test(base)) return url;
  return `${base}${base.includes('?') ? '&' : '?'}app=1${hash ? `#${hash}` : ''}`;
}

export function WebPageHost() {
  const styles = useStyles();
  const { colors: COLORS, statusBar } = useTheme();
  const insets = useSafeAreaInsets();
  const [page, setPage] = useState(null);
  const [visible, setVisible] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0); // bump to load again after a failure
  const webRef = useRef(null);
  const canGoBack = useRef(false);

  useEffect(() => {
    host = (p) => {
      setPage(p);
      setFailed(false);
      canGoBack.current = false;
      setVisible(true);
    };
    return () => { host = null; };
  }, []);

  const close = useCallback(() => setVisible(false), []);

  // Android back: back through pages followed inside, then close.
  const onBack = () => {
    if (canGoBack.current && !failed) webRef.current?.goBack();
    else close();
  };

  // Our own pages load here; everything else goes outside the app.
  const onShouldStartLoad = (req) => {
    if (req.isTopFrame === false) return true;
    if (req.url === 'about:blank') return true;
    if (OWN_HOST.test(req.url)) {
      // Another of our pages loading in full: keep the site's frame hidden.
      if (/[?&]app=1(&|$)/.test(req.url.split('#')[0])) return true;
      setPage((p) => (p ? { ...p, url: withAppFlag(req.url) } : p));
      return false;
    }
    if (/^https?:/i.test(req.url)) {
      WebBrowser.openBrowserAsync(req.url).catch(() => Linking.openURL(req.url).catch(() => {}));
    } else {
      Linking.openURL(req.url).catch(() => {}); // mailto:, tel:
    }
    return false;
  };

  const retry = () => {
    setFailed(false);
    setAttempt((n) => n + 1);
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onBack}
      statusBarTranslucent
    >
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <StatusBar barStyle={statusBar} />
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.back}
            onPress={close}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Feather name="chevron-left" size={24} color={COLORS.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.title} numberOfLines={1} accessibilityRole="header">{page?.title || ''}</Text>
          <View style={styles.back} />
        </View>

        {page && (failed ? (
          <View style={styles.state}>
            <Ionicons name="cloud-offline-outline" size={44} color={COLORS.textMuted} />
            <Text style={styles.stateTitle}>Couldn't load this page</Text>
            <Text style={styles.stateText}>Check your connection and try again.</Text>
            <TouchableOpacity style={styles.retry} onPress={retry} accessibilityRole="button">
              <Text style={styles.retryText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <WebView
            key={`${page.id}-${attempt}`}
            ref={webRef}
            source={{ uri: page.url }}
            style={styles.web}
            containerStyle={styles.web}
            startInLoadingState
            renderLoading={() => (
              <View style={styles.loading}>
                <ActivityIndicator color={COLORS.accent} />
              </View>
            )}
            onShouldStartLoadWithRequest={onShouldStartLoad}
            onNavigationStateChange={(nav) => { canGoBack.current = nav.canGoBack; }}
            onError={() => setFailed(true)}
            onHttpError={(e) => { if (e.nativeEvent.statusCode >= 500) setFailed(true); }}
            setSupportMultipleWindows={false}
            allowsBackForwardNavigationGestures
            decelerationRate="normal"
            contentInset={{ bottom: insets.bottom }}
          />
        ))}
      </View>
    </Modal>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.surface,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 52,
    paddingHorizontal: SIZES.spacing_sm,
    backgroundColor: COLORS.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  back: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    textAlign: 'center',
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  web: {
    flex: 1,
    backgroundColor: PAGE_BG,
  },
  loading: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: PAGE_BG,
  },
  state: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SIZES.spacing_xl,
    backgroundColor: PAGE_BG,
  },
  stateTitle: {
    marginTop: SIZES.spacing_md,
    fontSize: SIZES.lg,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  stateText: {
    marginTop: SIZES.spacing_xs,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  retry: {
    marginTop: SIZES.spacing_lg,
    paddingHorizontal: SIZES.spacing_xl,
    paddingVertical: SIZES.spacing_md,
    borderRadius: SIZES.radius_full,
    backgroundColor: COLORS.primaryFill,
  },
  retryText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
    includeFontPadding: false,
  },
}));
