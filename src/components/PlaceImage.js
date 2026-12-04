import React, { useEffect, useRef, useState } from 'react';
import { Image } from 'expo-image';
import { isPlacePhoto, loadPlacePhoto, peekPlacePhoto } from '../services/placePhotoStore';

/**
 * expo-image's Image, for any picture that may be a Google place photo. Those
 * come from memory (services/placePhotoStore): downloaded once while the app
 * is open and never saved on the phone. Any other picture loads as usual.
 *
 * Takes the same props as Image.
 */
export default function PlaceImage({ source, onError, ...rest }) {
  const uri = source?.uri;
  const google = isPlacePhoto(uri);
  const [loaded, setLoaded] = useState(null); // { uri, photo }
  const photo = google ? (loaded?.uri === uri ? loaded.photo : peekPlacePhoto(uri)) : null;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    if (!google) return undefined;
    let cancelled = false;
    loadPlacePhoto(uri)
      .then((p) => { if (!cancelled) setLoaded({ uri, photo: p }); })
      .catch((e) => { if (!cancelled) onErrorRef.current?.({ error: e.message }); });
    return () => { cancelled = true; };
  }, [google, uri]);

  if (!google) return <Image source={source} onError={onError} {...rest} />;
  return <Image {...rest} source={photo ? { uri: photo } : null} onError={onError} cachePolicy="memory" />;
}
