/* Ride Together: the iPhone app's extras (app v5.13). Loaded last. On the website this file does nothing.
   Inside the app (Capacitor), it:
   - sends "Where's everyone" locations from the background too: navigator.geolocation's watchPosition/clearWatch are
     handed to the BackgroundGeolocation plugin, so ride.js's sharing code works unchanged and keeps going with the phone locked
   - opens invite links (ridetogether://join?… or https://…?join=…) in the app, like ?join= does on the website
   - gives navigator.share to the Share plugin when the web view hasn't got one
   - signs the rider in to RevenueCat (in-app purchase) once a key is set in js/config.js (TOUR_CONFIG.revenuecat)
   - hides the launch screen once the first screen has drawn */
(function () {
  const C = window.Capacitor;
  if (!C || typeof C.isNativePlatform !== 'function' || !C.isNativePlatform()) return;
  document.documentElement.classList.add('native');
  const plug = name => { try { return (C.Plugins && C.Plugins[name]) || (C.registerPlugin && C.registerPlugin(name)); } catch (e) { return null; } };

  /* background location: watchPosition/clearWatch through the plugin */
  const BG = plug('BackgroundGeolocation');
  if (BG && navigator.geolocation) {
    const ids = new Map(); let n = 0;
    navigator.geolocation.watchPosition = (ok, bad) => {
      const key = 'bg' + (++n);
      BG.addWatcher({ backgroundMessage: 'Sharing your location with the crew.', backgroundTitle: 'Ride Together', requestPermissions: true, stale: false, distanceFilter: 30 },
        (loc, err) => {
          if (err) { if (bad) bad({ code: err.code === 'NOT_AUTHORIZED' ? 1 : 2, message: err.message || '' }); return; }
          if (loc && ok) ok({ coords: { latitude: loc.latitude, longitude: loc.longitude, accuracy: loc.accuracy, speed: loc.speed, heading: loc.bearing ?? null }, timestamp: loc.time || Date.now() });
        }).then(id => { if (ids.has(key)) ids.set(key, id); else BG.removeWatcher({ id }); });
      ids.set(key, null); return key;
    };
    navigator.geolocation.clearWatch = key => { const id = ids.get(key); ids.delete(key); if (id) BG.removeWatcher({ id }).catch(() => {}); };
    window.NATIVE_BG_LOCATION = true;
  }

  /* the share sheet */
  const SH = plug('Share');
  if (SH && !navigator.share) navigator.share = o => SH.share({ title: o.title, text: o.text, url: o.url, dialogTitle: o.title });

  /* invite links opened in the app */
  const AP = plug('App');
  function takeJoin(url) {
    try { const u = new URL(url), id = u.searchParams.get('join'); if (!id) return;
      sessionStorage.setItem('tru-join', JSON.stringify({ id, n: u.searchParams.get('n') || '' }));
      if (typeof S !== 'undefined' && S.user && typeof joinMaybe === 'function') joinMaybe(); } catch (e) {}
  }
  if (AP) { AP.addListener('appUrlOpen', e => takeJoin(e && e.url)); if (AP.getLaunchUrl) AP.getLaunchUrl().then(r => r && r.url && takeJoin(r.url)).catch(() => {}); }

  /* in-app purchase: RevenueCat knows each rider by their Firebase uid */
  const PU = plug('Purchases'), key = window.TOUR_CONFIG && TOUR_CONFIG.revenuecat;
  if (PU && key && typeof enter === 'function') {
    let ready = PU.configure({ apiKey: key }).catch(() => {});
    const _enter = enter;
    enter = async function (u) { await _enter(u); if (u) ready.then(() => PU.logIn({ appUserID: u.uid })).catch(() => {}); };
  }

  /* launch screen */
  const SP = plug('SplashScreen');
  if (SP) { const hide = () => SP.hide().catch(() => {}); window.addEventListener('load', () => setTimeout(hide, 300)); setTimeout(hide, 4000); }
})();
