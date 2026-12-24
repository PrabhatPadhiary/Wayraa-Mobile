import React, { useRef, useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  StatusBar,
  ScrollView,
  Keyboard,
  KeyboardAvoidingView,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { SIZES } from '../constants';
import { useTheme, themedStyles } from '../context/ThemeContext';
import { useIsFocused } from '@react-navigation/native';
import Reanimated, { FadeIn, useSharedValue, useAnimatedStyle, withTiming, Easing, interpolate, runOnJS } from 'react-native-reanimated';
import { Image as PlainImage } from 'expo-image';
import { DateRangeSheet } from '../components';
import PlaceSearchField from '../components/PlaceSearchField';
import useAuth from '../hooks/useAuth';
import { auth } from '../config';
import { createTrip, addPlaceToTrip, getPlaceDetails, placeCoords, findCityOf, AuthRequiredError, useAgencyMode } from '../services';
import AgencyTripForm from '../components/AgencyTripForm';
import AgencyDestinationSuggestions from '../components/AgencyDestinationSuggestions';
import { showAlert } from '../components/AppDialog';
import { showPassFlip } from '../components/PassFlipOverlay';
import SignInSheet from '../components/SignInSheet';
import DestinationPicker from '../components/DestinationPicker';
import CreateTripTicket from '../components/CreateTripTicket';
import BookableActivities from '../components/BookableActivities';
import SlideToConfirm from '../components/SlideToConfirm';
import { openOffer } from '../services/offersService';

import { formatDateRange } from '../utils/tripDates';
import { getTripDraft, findTripDraftFor, saveTripDraft, clearTripDraft, clearTripDraftsFor, newDraftId } from '../services/tripDraft';

// The sheet under the ticket: warm paper (also the ticket's notches).
const SHEET_BG = '#F4F1EC';

/**
 * CreateTripScreen - first step of trip creation, seeded from a destination.
 * Opens over the tabs (slides up), so a tab button can't drop it half done.
 *
 * One short form: where, when, how many, and a name (filled in for you).
 * Opened with no destination (My Trips, Explore's button), it starts with a
 * full-screen "Where to?" search instead; picking one opens the form.
 *
 * Guests can fill it in too: Create asks them to sign in (or sign up), then
 * comes back here and creates the trip. Signing in is asked for once there's
 * a trip worth saving, not before.
 *
 *  - Leaving with changes (✕, back, swipe down) asks "Discard this trip?".
 *  - What's filled in is saved on the phone as you go; next time, an
 *    unfinished trip is offered back ("Continue your trip to Dubai?").
 *
 * Route params: { placeId, name, secondary, photoUrl, lat, lng } (the
 * destination, filled in; you can change it on the form), optionally
 * `addPlace` (a trip-place DTO, from "Create a new trip" in Add to trip: that
 * place is saved to the new trip once it's created) with `cityOf` (that place,
 * whose city becomes the destination: looked up, or left empty), or { resumeDraftId } from
 * an unfinished-trip row on Home / My Trips (fills that one straight in).
 */
const defaultTripName = (destName) => (destName ? `Trip to ${destName}` : '');

export default function CreateTripScreen({ navigation, route }) {
  const styles = useStyles();
  const { colors: COLORS, statusBar } = useTheme();
  const insets = useSafeAreaInsets();
  // Agency mode: a plain form (no ticket, no "Where to?" cards, no tours, no
  // slide or print), straight into the trip once it's made.
  const agencyMode = useAgencyMode();
  // What's typed in the destination search (agency: suggestions until then).
  const [destQuery, setDestQuery] = useState('');
  // Scrolled past the photo: dark status bar on a white strip.
  const bottomPad = insets.bottom + SIZES.spacing_sm;
  // The destination: from the route, or from an unfinished trip you continue.
  const [dest, setDest] = useState(() => {
    const p = route.params || {};
    return { placeId: p.placeId, name: p.name, secondary: p.secondary, photoUrl: p.photoUrl, lat: p.lat, lng: p.lng };
  });
  const { placeId, name, secondary, photoUrl, lat, lng } = dest;
  const { isAuthenticated, isAuthReady } = useAuth();
  // What the form opened with, to tell whether anything has changed.
  const initialPlaceId = useRef(dest.placeId);
  // A place to save to the new trip (from Add to trip on a place page).
  const [addPlace, setAddPlace] = useState(route.params?.addPlace || null);
  // Choosing another destination: the search field is open.
  const [changingDest, setChangingDest] = useState(!dest.placeId);
  // No destination to start from: the full-screen "Where to?" step first.
  // (Not while looking up a place's city, or continuing an unfinished trip.)
  // A picked card's photo, flying into the hero (PhotoFlight).
  const [flight, setFlight] = useState(null);
  // Where it lands: the ticket's photo window, on screen.
  const [flightTo, setFlightTo] = useState(null);
  // The flying photo stays over the window until the real one there has
  // loaded too, then simply goes (same picture, same place: no gap).
  const [landed, setLanded] = useState(false);
  const [photoReady, setPhotoReady] = useState(false);
  useEffect(() => { setPhotoReady(false); }, [photoUrl]);
  useEffect(() => {
    if (!flight) return undefined;
    if (landed && photoReady) {
      setFlight(null);
      setLanded(false);
      return undefined;
    }
    // If the window can't be found, or its photo won't load: stop waiting.
    const t = setTimeout(() => { setFlight(null); setLanded(false); }, landed ? 1500 : 900);
    return () => clearTimeout(t);
  }, [flight, flightTo, landed, photoReady]);
  // The form was reached from "Where to?": back goes there, not out.
  const [fromPicker, setFromPicker] = useState(false);
  const [picking, setPicking] = useState(
    !agencyMode && !dest.placeId && !route.params?.cityOf && !route.params?.resumeDraftId,
  );
  // Must come after `picking`: only the form (not "Where to?") goes back there.
  const fromPickerRef = useRef(false);
  fromPickerRef.current = fromPicker && !picking;
  const latestPlaceId = useRef(dest.placeId);
  latestPlaceId.current = dest.placeId;
  // Looking up the city of the place you came from (cityOf).
  const [findingCity, setFindingCity] = useState(!!route.params?.cityOf && !route.params?.resumeDraftId);
  const [destMissing, setDestMissing] = useState(false);
  // Looking up the chosen place's coordinates (the tours wait for them).
  const [coordsPending, setCoordsPending] = useState(false);
  // The picked destination's details (photo, coordinates) while they load.
  const destDetails = useRef(null);

  const [tripName, setTripName] = useState(defaultTripName(name));
  // ISO strings (UTC midnight) or null, chosen on the range calendar.
  const [startDate, setStartDate] = useState(null);
  const [endDate, setEndDate] = useState(null);
  const [datesOpen, setDatesOpen] = useState(false);
  const [travelers, setTravelers] = useState(1);
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  // Missing name: shown under the name field (red border), which gets focus.
  const [nameMissing, setNameMissing] = useState(false);
  const ticketRef = useRef(null);
  // Create: the ticket is flipping over (a copy, above everything): hide this one.
  const [flipping, setFlipping] = useState(false);
  // A guest tapped Create: the sign-in sheet, over the form.
  const [signInOpen, setSignInOpen] = useState(false);
  // They went on to Login / Sign up (email): create the trip once they're back.
  const createAfterSignIn = useRef(false);
  const focused = useIsFocused();

  // Anything changed from a fresh form? (Only then is there something to save or lose.)
  const dirty = dest.placeId !== initialPlaceId.current
    || tripName.trim() !== defaultTripName(name)
    || !!startDate || !!endDate || travelers !== 1 || !!description.trim();

  // ── Unfinished trip from before ──
  // This form's draft id: an existing unfinished trip's, or a new one. Other
  // destinations' unfinished trips are left alone.
  const draftId = useRef(route.params?.resumeDraftId || newDraftId());
  const clearDraft = () => clearTripDraft(draftId.current);
  // Set while the trip is being created, and for good once it is: no more
  // saving the draft. (The destination's photo can arrive mid-creation and
  // count as a change; its save would then land after the draft was cleared
  // and bring back "Continue your trip" for a trip that exists.)
  const noMoreSaves = useRef(false);
  const [draftChecked, setDraftChecked] = useState(false);
  // Fill the form from an unfinished trip.
  const restore = (draft) => {
    if (draft.dest?.name) {
      setDest(draft.dest);
      initialPlaceId.current = draft.dest.placeId;
      setChangingDest(false);
      setPicking(false);
    }
    if (draft.addPlace) setAddPlace(draft.addPlace);
    setTripName(draft.tripName || '');
    setStartDate(draft.startDate || null);
    setEndDate(draft.endDate || null);
    setTravelers(draft.travelers || 1);
    setDescription(draft.description || '');
  };
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // From an unfinished-trip row: you've already chosen to continue.
        if (route.params?.resumeDraftId) {
          const draft = await getTripDraft(route.params.resumeDraftId);
          if (cancelled) return;
          if (draft) {
            restore(draft);
          } else {
            // Gone meanwhile (expired or discarded).
            allowLeave.current = true;
            navigation.goBack();
            showAlert('That trip is gone', 'Pick a destination to start a new trip.');
          }
          return;
        }
        // Started from a destination you already have an unfinished trip for.
        const draft = await findTripDraftFor(route.params?.placeId);
        if (cancelled || !draft) return;
        showAlert(
          `Continue your trip to ${draft.dest?.name || 'here'}?`,
          `You started "${draft.tripName || 'a trip'}" earlier and didn't finish it.`,
          [
            { text: 'Start fresh', style: 'cancel', onPress: () => clearTripDraft(draft.id) },
            {
              text: 'Continue',
              onPress: () => {
                draftId.current = draft.id;
                restore(draft);
              },
            },
          ],
          { cancelable: false },
        );
      } catch {
        // No draft to offer.
      } finally {
        if (!cancelled) setDraftChecked(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Save as you go, from the moment the form opens (after the check above,
  // so an old draft isn't overwritten before you've chosen). Even an
  // untouched form is kept, in case the app is closed with it open; closing
  // it yourself without changes forgets it (below).
  useEffect(() => {
    if (!draftChecked) return undefined;
    if (!dest?.name) return undefined; // nothing to plan around yet
    if (noMoreSaves.current) return undefined;
    const t = setTimeout(() => {
      if (noMoreSaves.current) return;
      saveTripDraft({ id: draftId.current, dest, tripName, startDate, endDate, travelers, description, addPlace });
    }, 400);
    return () => clearTimeout(t);
  }, [draftChecked, dest, tripName, startDate, endDate, travelers, description, addPlace]);

  // ── Leaving with changes: ask first ──
  const allowLeave = useRef(false);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const submittingRef = useRef(submitting);
  submittingRef.current = submitting;
  const signedInRef = useRef(isAuthenticated);
  signedInRef.current = isAuthenticated;
  // The form as it is now, for "Save for later" (the listener is set up once).
  const latest = useRef(null);
  latest.current = { dest, tripName, startDate, endDate, travelers, description, addPlace };
  useEffect(() => navigation.addListener('beforeRemove', (e) => {
    if (allowLeave.current) return;
    // Mid-creation (e.g. Android back): stay until it's done.
    if (submittingRef.current) {
      e.preventDefault();
      return;
    }
    // On the form after "Where to?" (Android back, swipe): back to it.
    if (fromPickerRef.current) {
      e.preventDefault();
      backToPickerRef.current();
      return;
    }
    // No destination yet: nothing worth keeping, so no question either.
    if (!dirtyRef.current || !latest.current.dest?.name) {
      // Closed on purpose without filling anything in: nothing to keep.
      clearDraft();
      return;
    }
    e.preventDefault();
    const leave = () => {
      allowLeave.current = true;
      navigation.dispatch(e.data.action);
    };
    const f = latest.current;
    const summary = [f.tripName.trim() || 'Your trip', formatDateRange(f.startDate, f.endDate)].filter(Boolean).join(' · ');
    // A guest's trip can't be kept for later (that needs an account).
    if (!signedInRef.current && !auth.currentUser) {
      showAlert('Discard this trip?', summary, [
        { text: 'Keep editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: leave },
      ]);
      return;
    }
    showAlert('Leave this trip?', summary, [
      {
        text: 'Save for later',
        icon: 'bookmark-outline',
        // Kept on the phone; Home and My Trips show it under "Unfinished".
        onPress: async () => {
          await saveTripDraft({
            id: draftId.current, dest: f.dest, tripName: f.tripName, startDate: f.startDate,
            endDate: f.endDate, travelers: f.travelers, description: f.description, addPlace: f.addPlace,
          });
          leave();
        },
      },
      {
        text: 'Discard',
        style: 'destructive',
        icon: 'trash-outline',
        onPress: () => {
          clearDraft();
          leave();
        },
      },
      { text: 'Keep editing', style: 'cancel' },
    ]);
  }), [navigation]);

  const close = useCallback(() => navigation.goBack(), [navigation]);

  // Back from the form to "Where to?": the destination goes (and the
  // unfinished trip saved for it), dates and travellers stay. A name you
  // didn't change goes with the destination.
  const resumedDraft = useRef(false);
  // Where on "Where to?" the destination was picked (category, card), and
  // whether it was a card: back there, the photo flies home into it.
  const pickerSpot = useRef(null);
  const pickedCardId = useRef(null);
  const [returnFlight, setReturnFlight] = useState(null); // { from, uri, placeId }
  const [returnTo, setReturnTo] = useState(null);
  useEffect(() => {
    if (!returnFlight || returnTo) return undefined;
    const t = setTimeout(() => setReturnFlight(null), 900); // its card never showed
    return () => clearTimeout(t);
  }, [returnFlight, returnTo]);

  const backToPicker = () => {
    const uri = photoUrl;
    const id = placeId;
    if (pickedCardId.current && pickedCardId.current === id && uri && ticketRef.current?.measurePhoto) {
      ticketRef.current.measurePhoto((rect) => leaveForPicker(rect ? { from: rect, uri, placeId: id } : null));
    } else {
      leaveForPicker(null);
    }
  };
  const leaveForPicker = (flightHome) => {
    Keyboard.dismiss();
    setReturnTo(null);
    setReturnFlight(flightHome);
    // A trip picked just now: forget what was saved for it. An unfinished
    // trip you continued stays unfinished (it's listed on the picker).
    if (!resumedDraft.current) clearDraft();
    resumedDraft.current = false;
    draftId.current = newDraftId();
    setTripName((t) => (t.trim() === defaultTripName(name) ? '' : t));
    setDest({});
    initialPlaceId.current = undefined;
    destDetails.current = null;
    setAddPlace(null);
    setChangingDest(true);
    setDestMissing(false);
    setNameMissing(false);
    setError('');
    setPicking(true);
  };
  const backToPickerRef = useRef(backToPicker);
  backToPickerRef.current = backToPicker;

  // A new destination from the search: shown straight away, with its photo
  // and coordinates filled in when the details arrive. A trip name you
  // haven't changed follows it ("Trip to Goa" -> "Trip to Jaipur").
  const chooseDestination = (result) => {
    // A curated card brings its own photo: kept (Google's is only a fallback).
    const next = { placeId: result.placeId, name: result.name, secondary: result.secondary, photoUrl: result.photoUrl };
    setTripName((t) => (t.trim() === defaultTripName(name) || !t.trim() ? defaultTripName(result.name) : t));
    if (nameMissing) setNameMissing(false);
    setDest(next);
    setChangingDest(false);
    setDestMissing(false);
    setCoordsPending(true);
    const loading = getPlaceDetails(result.placeId).then((details) => {
      const c = placeCoords(details);
      const filled = { ...next, photoUrl: next.photoUrl || details?.photoUrl || undefined, lat: c?.lat, lng: c?.lng };
      // Only if it's still the one chosen.
      setDest((d) => (d.placeId === next.placeId ? filled : d));
      return filled;
    }).catch(() => next);
    loading.finally(() => setCoordsPending(false));
    destDetails.current = { placeId: next.placeId, loading };
  };

  // From a place (Bangalore Palace): the trip is to its city (Bengaluru).
  // Not found: the field stays empty for you to fill in.
  useEffect(() => {
    if (!findingCity) return undefined;
    let cancelled = false;
    findCityOf(route.params.cityOf)
      .then((city) => {
        if (cancelled || !city) return;
        // Only if you haven't picked one meanwhile.
        if (latestPlaceId.current) return;
        initialPlaceId.current = city.placeId; // filled in for you, not a change
        chooseDestination(city);
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setFindingCity(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = async () => {
    setError('');
    Keyboard.dismiss();

    if (!placeId) {
      if (findingCity) return; // a moment more
      setDestMissing(true);
      setChangingDest(true);
      return;
    }
    if (!tripName.trim()) {
      setNameMissing(true);
      ticketRef.current?.focusName();
      return;
    }

    // A guest: the trip is ready, so now ask them to sign in to save it, in
    // a sheet over the form (SignInSheet, below); the trip is created as
    // soon as they're in. (Firebase's own answer too: the hook's state can
    // lag a moment behind.)
    if (!isAuthenticated && !auth.currentUser) {
      setSignInOpen(true);
      return;
    }

    const startIso = startDate || null;
    const endIso = endDate || null;

    setSubmitting(true);
    noMoreSaves.current = true;
    // The boarding pass starts printing straight away (in place of a loader)
    // and always plays in full; it waits near the end until the trip is saved.
    let settle;
    const saving = new Promise((resolve, reject) => { settle = { resolve, reject }; });
    saving.catch(() => {}); // handled below and by the flip
    // Where the ticket is, for the flip (a copy is drawn there; the real one hides).
    const frontRect = agencyMode ? null : await new Promise((resolve) => {
      if (!ticketRef.current?.measure) { resolve(null); return; }
      ticketRef.current.measure(resolve);
    });
    if (frontRect) setFlipping(true);
    // Agency mode: no ticket printing, the button just shows it's busy.
    const printed = agencyMode ? saving.catch(() => {}) : showPassFlip({
      front: frontRect ? <CreateTripTicket {...ticketProps} bare /> : null,
      frontRect,
      // The back: the new trip's pass, exactly as the trip page and My Trips show it.
      pass: {
        id: `new-${placeId}`,
        name: tripName.trim(),
        primaryDestination: dest?.name,
        startDate: startIso,
        endDate: endIso,
        travelersCount: travelers,
        members: [],
        memberCount: travelers,
      },
      trip: { id: `new-${placeId}`, name: tripName.trim() },
      ready: saving,
    });
    try {
      // A just-picked destination: wait for its photo and coordinates.
      let target = dest;
      if (destDetails.current?.placeId === placeId) target = await destDetails.current.loading;
      const created = await createTrip({
        name: tripName.trim(),
        startDate: startIso,
        endDate: endIso,
        travelersCount: travelers,
        description: description.trim() || null,
        primaryDestination: target.name,
        coverPhotoUrl: target.photoUrl,
        destination: {
          googlePlaceId: target.placeId,
          name: target.name,
          latitude: target.lat,
          longitude: target.lng,
          photoUrl: target.photoUrl,
        },
      });
      // Came from "Add to trip" on a place: save that place to the new trip.
      // The trip exists either way, so a failure here only gets a note.
      let placeNote = null;
      if (addPlace && created?.id && created?.destination?.id) {
        try {
          await addPlaceToTrip(created.id, created.destination.id, addPlace);
        } catch {
          placeNote = `We couldn't add ${addPlace.placeName || 'the place'} to it. Add it again from its page.`;
        }
      }
      // Created: nothing left to save or ask about.
      allowLeave.current = true;
      clearDraft();
      // And any other unfinished trip to the same place: it's planned now.
      clearTripDraftsFor(target.placeId);
      settle.resolve();
      // Open the trip now, under the flip: it loads while the pass finishes,
      // then the pass flies onto its first card (printLanding). Going to Main
      // closes this form (it sits on top) and opens the new trip in My Trips;
      // `initial: false` keeps the My Trips list underneath, so back goes to
      // the list. The Home tab stays on the page you started from.
      navigation.navigate('Main', created?.id
        ? {
          screen: 'MyTrips',
          // justCreated: the trip screen greets it once ("Your trip is ready").
          params: {
            screen: 'TripDetail',
            params: { tripId: created.id, tripName: created.name, justCreated: true, printLanding: !agencyMode },
            initial: false,
          },
        }
        : { screen: 'MyTrips' });
      await printed;
      if (placeNote) showAlert('Trip created', placeNote);
    } catch (e) {
      noMoreSaves.current = false; // not created: keep saving what you change
      settle.reject(e); // closes the flip
      await printed;
      setFlipping(false); // the form's own ticket again
      if (e instanceof AuthRequiredError) {
        setError('Your session expired. Please sign in again.');
      } else {
        setError(e?.message || 'Could not create the trip. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  // Back from signing in (a guest tapped Create): create the trip now. Back
  // without signing in (closed it, or "Explore as a guest"): the form's still
  // here, as they left it.
  useEffect(() => {
    if (!focused || !createAfterSignIn.current) return;
    createAfterSignIn.current = false;
    if (isAuthenticated || auth.currentUser) handleSubmit();
  }, [focused, isAuthenticated]); // eslint-disable-line react-hooks/exhaustive-deps

  // The ticket's fields (shared by the form and the copy that flips on Create).
  const ticketProps = {
    seed: placeId,
    name,
    secondary,
    tripName,
    onChangeTripName: (t) => {
      setTripName(t);
      if (nameMissing && t.trim()) setNameMissing(false);
    },
    namePlaceholder: 'Name your trip',
    nameMissing,
    startDate,
    endDate,
    onPressDates: () => setDatesOpen(true),
    travelers,
    onChangeTravelers: setTravelers,
    onChangeDestination: fromPicker ? backToPicker : () => setChangingDest(true),
    photoUrl,
  };

  // ── "Where to?": the first step when there's no destination yet ──
  if (picking) {
    return (
      <View style={styles.flex}>
      <DestinationPicker
        onClose={close}
        initialIndex={pickerSpot.current?.index}
        returningPlaceId={returnFlight?.placeId}
        onReturnTarget={(rect) => (rect ? setReturnTo(rect) : setReturnFlight(null))}
        onPick={(result, from, spot) => {
          pickerSpot.current = spot || null;
          pickedCardId.current = from ? result.placeId : null;
          setReturnFlight(null);
          chooseDestination(result);
          // A card: its photo grows from where it sat into the hero.
          if (from) setFlight(from);
          setFromPicker(true);
          setPicking(false);
        }}
        onResume={(draft) => {
          draftId.current = draft.id;
          resumedDraft.current = true;
          restore(draft);
          setFromPicker(true);
        }}
      />
      {/* Back from the form: the ticket's photo flies home into its card. */}
      {!!returnFlight && !!returnTo && (
        <PhotoFlight
          from={{ ...returnFlight.from, uri: returnFlight.uri }}
          to={returnTo}
          fromRadius={18}
          toRadius={24}
          onDone={() => { setReturnFlight(null); setReturnTo(null); }}
        />
      )}
      </View>
    );
  }

  return (
    <View style={[styles.container, agencyMode && styles.containerAgency]}>
      <StatusBar barStyle={statusBar} animated />

      {/* Header: close (or back to "Where to?" after picking there) and the title. */}
      <View style={[styles.header, agencyMode && styles.headerAgency, { paddingTop: insets.top + SIZES.spacing_sm }]}>
        <TouchableOpacity
          style={styles.headerButton}
          onPress={fromPicker ? backToPicker : close}
          accessibilityLabel={fromPicker ? 'Back to destinations' : 'Close'}
          accessibilityRole="button"
          activeOpacity={0.8}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name={fromPicker ? 'chevron-back' : 'close'} size={22} color={COLORS.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} accessibilityRole="header">New trip</Text>
        <View style={styles.headerButtonSpace} />
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior="padding"
      >
        <ScrollView
          contentContainerStyle={[styles.scrollGrow, { paddingBottom: SIZES.spacing_sm }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* The form, on a white sheet that overlaps the photo. Order:
              where, when, how many, then the name (filled in for you). The
              description went: it's added on the trip page, if wanted. */}
          {/* The ticket, then ideas for the trip under it; Create stays
              pinned at the bottom (below), so the page is full either way. */}
          <Reanimated.View
            entering={FadeIn.duration(260)}
            style={styles.formSheet}
          >

          {/* Choosing (or changing) where to: the search, in place of the ticket. */}
          {findingCity && !placeId ? (
            <View style={styles.destRow} accessibilityLiveRegion="polite">
              <View style={styles.destIcon}>
                <ActivityIndicator size="small" color={COLORS.accentText} />
              </View>
              <Text style={[styles.destSecondary, styles.destText]}>Finding the city…</Text>
            </View>
          ) : (changingDest || !placeId) ? (
            <>
              {agencyMode ? (
                // Agency: one clear question; the keyboard's up, so the
                // suggestions fill the page as you type.
                <View style={styles.agencyAsk}>
                  <Text style={styles.agencyAskTitle}>Where's the trip to?</Text>
                  <Text style={styles.agencyAskSub}>Pick the main city or region. You can add more stops after.</Text>
                </View>
              ) : (
                <Text style={styles.fieldLabel}>Where to?</Text>
              )}
              <PlaceSearchField
                onSelect={(r) => { setDestQuery(''); chooseDestination(r); }}
                placeholder={agencyMode ? 'Search a city or region' : 'Where to? e.g. Goa, Kyoto, Iceland'}
                icon="map-pin"
                regionsOnly
                autoFocus={agencyMode || !!placeId || destMissing}
                onQueryChange={setDestQuery}
              />
              {/* Agency, nothing typed yet: your recent places, then popular ones. */}
              {agencyMode && !destQuery.trim() && (
                <AgencyDestinationSuggestions
                  onPick={(d) => { setDestQuery(''); chooseDestination(d); }}
                />
              )}
              {destMissing ? (
                <View style={styles.fieldError} accessibilityLiveRegion="polite">
                  <Ionicons name="alert-circle" size={15} color={COLORS.error} />
                  <Text style={styles.fieldErrorText}>Choose where you're going</Text>
                </View>
              ) : !!placeId && (
                <TouchableOpacity onPress={() => setChangingDest(false)} style={styles.keepDest} accessibilityRole="button">
                  <Text style={styles.keepDestText}>Keep {name}</Text>
                </TouchableOpacity>
              )}
            </>
          ) : (
            agencyMode ? (
              <AgencyTripForm ref={ticketRef} {...ticketProps} />
            ) : (
            // The trip as a ticket: name, where, when, who.
            <View style={flipping && styles.hidden}>
              <CreateTripTicket
                ref={ticketRef}
                {...ticketProps}
                photoHidden={!!flight}
                onPhotoLayout={setFlightTo}
                onPhotoLoad={() => setPhotoReady(true)}
              />
            </View>
            )
          )}
          {!!addPlace && (
            <View style={styles.addPlaceNote}>
              <Ionicons name="bookmark" size={13} color={COLORS.textSecondary} />
              <Text style={styles.addPlaceText} numberOfLines={2}>
                {addPlace.placeName || 'This place'} will be saved to this trip
              </Text>
              <TouchableOpacity
                onPress={() => setAddPlace(null)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel={`Don't save ${addPlace.placeName || 'this place'} to the trip`}
              >
                <Ionicons name="close" size={15} color={COLORS.textMuted} />
              </TouchableOpacity>
            </View>
          )}

            {/* Ideas for the trip: tours there you can book (Viator, their
                own photos: nothing on the Google bill). Opens Viator's page in
                the app's browser, so the form stays as it is. Hidden when the
                place has none, or before its coordinates are known. */}
            {!!placeId && !changingDest && !agencyMode && (
              <View style={styles.ideas}>
                <BookableActivities
                  source={{ kind: 'destination', name, lat, lng }}
                  variant="plain"
                  compact
                  pending={coordsPending}
                  inset={SIZES.spacing_lg}
                  title={() => `While you're in ${name}…`}
                  titleStyle={styles.ideasTitle}
                  onPressOffer={(offer) => openOffer(offer.bookingUrl)}
                />
              </View>
            )}
          </Reanimated.View>
        </ScrollView>

        {/* Create: pinned to the bottom, above the keyboard when it's up. */}
        <View style={[styles.footer, { paddingBottom: bottomPad }]}>
          {!!error && <Text style={styles.footerError}>{error}</Text>}
            {/* The last step: slide to create ("Plan a trip to Maldives"). */}
            {agencyMode ? (
              // Shown once there's a place (before that there's nothing to create).
              (!!placeId && !changingDest) && (
              <TouchableOpacity
                style={[styles.agencyCreate, submitting && styles.agencyCreateBusy]}
                onPress={handleSubmit}
                disabled={submitting}
                activeOpacity={0.88}
                accessibilityRole="button"
                accessibilityLabel="Create trip"
              >
                {submitting
                  ? <ActivityIndicator color={COLORS.white} />
                  : <Text style={styles.agencyCreateText}>Create trip</Text>}
              </TouchableOpacity>
              )
            ) : (
            <SlideToConfirm
              label={name
                ? <>Plan a trip to <Text style={styles.submitName}>{name}</Text></>
                : 'Slide to create your trip'}
              accessibilityLabel={name ? `Plan a trip to ${name}` : 'Create trip'}
              onConfirm={handleSubmit}
              busy={submitting}
            />
            )}
            {!isAuthenticated && isAuthReady && (
              <Text style={styles.guestNote}>Free. You'll sign in to save it.</Text>
            )}
        </View>
      </KeyboardAvoidingView>


      {/* A picked card's photo flying into the ticket's photo window. */}
      {!!flight && !!flightTo && (
        <PhotoFlight from={flight} to={flightTo} onDone={() => setLanded(true)} />
      )}

      {/* While creating: the form stays in view, dimmed and locked. */}

      {/* Guest saving the trip: sign in or sign up right here. */}
      <SignInSheet
        visible={signInOpen}
        onClose={() => setSignInOpen(false)}
        title="Save your trip"
        subtitle="Create a free account or sign in. Your trip is saved the moment you're in, and you can plan it with friends."
        preview={{
          photoUrl,
          title: tripName.trim() || defaultTripName(name) || 'Your trip',
          meta: [name, formatDateRange(startDate, endDate), `${travelers} ${travelers === 1 ? 'traveller' : 'travellers'}`]
            .filter(Boolean).join(' · '),
        }}
        onSignedIn={() => {
          setSignInOpen(false);
          // Once the sheet is away; the boarding pass prints over the form.
          setTimeout(handleSubmit, 300);
        }}
      />

      <DateRangeSheet
        visible={datesOpen}
        title="Trip dates"
        startDate={startDate}
        endDate={endDate}
        onClose={() => setDatesOpen(false)}
        onApply={(range) => {
          setStartDate(range.startDate);
          setEndDate(range.endDate);
          setDatesOpen(false);
        }}
      />
    </View>
  );
}

/**
 * A photo flying from one rectangle to another (a picked card into the
 * trip's hero): position, size and corners move together on the iOS sheet
 * curve, then it hands over to the real photo underneath (the same picture,
 * already loaded) and goes.
 */
function PhotoFlight({ from, to, onDone, fromRadius = 24, toRadius = 18 }) {
  const styles = useStyles();
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withTiming(1, { duration: 480, easing: Easing.bezier(0.32, 0.72, 0, 1) }, (finished) => {
      if (finished) runOnJS(onDone)();
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const style = useAnimatedStyle(() => ({
    left: interpolate(p.value, [0, 1], [from.x, to.x]),
    top: interpolate(p.value, [0, 1], [from.y, to.y]),
    width: interpolate(p.value, [0, 1], [from.width, to.width]),
    height: interpolate(p.value, [0, 1], [from.height, to.height]),
    borderRadius: interpolate(p.value, [0, 1], [fromRadius, toRadius]),
  }));
  return (
    <Reanimated.View pointerEvents="none" style={[styles.flight, style]}>
      <PlainImage source={{ uri: from.uri }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" />
    </Reanimated.View>
  );
}

const useStyles = themedStyles((COLORS, isDark) => StyleSheet.create({
  flight: {
    position: 'absolute',
    overflow: 'hidden',
    zIndex: 10,
  },
  container: {
    flex: 1,
    backgroundColor: SHEET_BG,
  },
  flex: {
    flex: 1,
  },
  containerAgency: { backgroundColor: COLORS.backgroundWarm },
  headerAgency: { backgroundColor: COLORS.backgroundWarm },
  agencyAsk: { marginTop: SIZES.spacing_md, marginBottom: SIZES.spacing_base },
  agencyAskTitle: { fontSize: SIZES.xl, lineHeight: 28, fontFamily: 'Poppins_700Bold', color: COLORS.textPrimary, includeFontPadding: false },
  agencyAskSub: { marginTop: 4, fontSize: SIZES.sm + 1, lineHeight: 19, fontFamily: 'Poppins_400Regular', color: COLORS.textSecondary, includeFontPadding: false },
  agencyCreate: {
    height: 54,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    backgroundColor: isDark ? COLORS.accentDeep : COLORS.inkFill,
  },
  agencyCreateBusy: { opacity: 0.85 },
  agencyCreateText: { fontSize: SIZES.base, fontFamily: 'Poppins_600SemiBold', color: COLORS.white, includeFontPadding: false },


  hidden: {
    opacity: 0,
  },
  // Full width (past the form's side padding), lined up by the row's inset.
  ideas: {
    marginTop: SIZES.spacing_base,
    marginHorizontal: -SIZES.spacing_lg,
  },
  ideasTitle: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  scrollGrow: {
    flexGrow: 1,
  },
  // No strip of its own: the page fits above it, nothing scrolls under.
  footer: {
    paddingHorizontal: SIZES.spacing_lg,
    paddingTop: SIZES.spacing_xs,
  },
  footerError: {
    marginBottom: SIZES.spacing_sm,
    fontSize: SIZES.md,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.error,
    textAlign: 'center',
    includeFontPadding: false,
  },
  formSheet: {
    padding: SIZES.spacing_lg,
    paddingTop: SIZES.spacing_xs,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SIZES.spacing_lg,
    paddingBottom: SIZES.spacing_sm,
    backgroundColor: SHEET_BG,
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 20,
    fontFamily: 'Poppins_700Bold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  headerButtonSpace: {
    width: 40,
  },
  headerButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
  },
  // Form
  fieldLabel: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    marginBottom: 6,
    marginTop: SIZES.spacing_md,
    includeFontPadding: false,
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius_md,
    paddingHorizontal: SIZES.spacing_base,
    paddingVertical: SIZES.spacing_md,
    fontSize: SIZES.base,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textPrimary,
    backgroundColor: COLORS.surface,
    includeFontPadding: false,
  },
  inputError: {
    borderColor: COLORS.error,
    borderWidth: 1.5,
    backgroundColor: isDark ? '#2A1C1B' : '#FDF8F8',
  },
  fieldError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 6,
  },
  fieldErrorText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_500Medium',
    color: COLORS.error,
    includeFontPadding: false,
  },
  destRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.spacing_md,
    paddingVertical: 10,
    paddingHorizontal: SIZES.spacing_md,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius_md,
    backgroundColor: COLORS.surface,
  },
  destIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: isDark ? '#3A2119' : '#FDEFEA',
  },
  destText: {
    flex: 1,
    minWidth: 0,
  },
  destName: {
    fontSize: SIZES.base,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  destSecondary: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  changeText: {
    fontSize: SIZES.md,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  keepDest: {
    alignSelf: 'flex-start',
    marginTop: 6,
    paddingVertical: 2,
  },
  keepDestText: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.accentText,
    includeFontPadding: false,
  },
  addPlaceNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: SIZES.spacing_sm,
  },
  addPlaceText: {
    flex: 1,
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  hint: {
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    marginTop: SIZES.spacing_sm,
    includeFontPadding: false,
  },



  guestNote: {
    marginTop: SIZES.spacing_sm,
    textAlign: 'center',
    fontSize: SIZES.sm,
    fontFamily: 'Poppins_400Regular',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },

  submitName: {
    fontFamily: 'Poppins_600SemiBold',
    color: COLORS.white,
  },
}));
