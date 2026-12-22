# Building the Ride Together iPhone app

The website and the iPhone app are the same files. [Capacitor](https://capacitorjs.com) wraps them in a native app, and
`js/native.js` switches on the app-only parts: location sharing with the phone locked, invite links, the share sheet,
in-app purchase and the launch screen. On the website `js/native.js` does nothing.

## 1. Get this Mac ready (once)

1. **Free up space.** Xcode and an iPhone simulator need about 40–50 GB free while installing. This Mac had 16 GB free.
2. **Update macOS.** Current Xcode needs a newer macOS than 14.4.1. Use System Settings › General › Software Update.
3. **Install Xcode** from the Mac App Store (free). Open it once, accept the licence, and let it install the iOS
   simulator when it asks. Then, in Terminal: `xcode-select --install` (adds git and the command line tools).
4. **Install Node.js** (the LTS version) from nodejs.org.

## 2. First build (once)

In Terminal, in the `bike-tours-r-us-phase1` folder:

```
npm install
npm run firebase      # rebuilds js/firebase-bundle.js from native/firebase-entry.js
npm run ios:add       # copies the website into www/, creates the ios/ project, adds the iPhone settings
npm run ios           # opens the project in Xcode
```

In Xcode, pick an iPhone simulator at the top and press ▶︎ Run.

After `npm run firebase`, check the website still signs in and loads tours before uploading the new bundle. It now
includes email verification and account deletion, so those no longer load Firebase from Google's website.

## 3. After changing the app

`npm run ios` copies the latest website files in and opens Xcode. Press ▶︎ Run.

## 4. On your own iPhone

Plug it in, choose it at the top of Xcode, and under Signing & Capabilities pick your Apple ID as the team. A free
Apple ID works for testing on your own phone for 7 days at a time. TestFlight, in-app purchase and the App Store need
the Apple Developer Program.

## Settings to decide before the App Store

- **App ID** in `capacitor.config.json` is `com.ridetogether.app` for now. It can't change once the app is created in
  App Store Connect, so pick the final one first (usually your domain backwards, e.g. `au.com.yourdomain.ridetogether`).
- **RevenueCat key**: put the public iOS key (starts `appl_`) in `js/config.js` as `revenuecat`.
- **App icon and launch screen**: a 1024×1024 icon, then `npx @capacitor/assets generate --ios`.

## Not in the app yet

- **Push notifications** need the paid Apple account (an APNs key) and a small Firebase function to send them.
- **Opening https invite links straight in the app** (universal links) needs your own domain. For now, invite links
  open the website, and `ridetogether://join?join=…` links open the app.
- **Maps**: OpenStreetMap's own tile servers may refuse map pictures requested from inside an app. Phase 2 moves maps
  to a commercial provider, which fixes this.
- **Tour pass purchases** need the paid Apple account, the `tour_pass` product in App Store Connect and RevenueCat, and
  the server step described in `firestore-paywall.rules`.
