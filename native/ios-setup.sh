#!/bin/sh
# Run once after "npx cap add ios" (npm run ios:add does it for you).
# Adds the iPhone settings the app needs to Info.plist: location wording, background location for "Where's everyone",
# the ridetogether:// link scheme for invites, and the export-compliance answer (standard encryption only).
set -e
cd "$(dirname "$0")/.."
P=ios/App/App/Info.plist
[ -f "$P" ] || { echo "No $P yet. Run: npx cap add ios"; exit 1; }
PB=/usr/libexec/PlistBuddy
set_str(){ $PB -c "Delete :$1" "$P" 2>/dev/null || true; $PB -c "Add :$1 string $2" "$P"; }
set_str CFBundleDisplayName "Ride Together"
set_str NSLocationWhenInUseUsageDescription "Ride Together shows your crew where you are on the map while you share your location."
set_str NSLocationAlwaysAndWhenInUseUsageDescription "So your crew can still see where you are when your phone is locked or in your pocket, until your sharing time runs out or you stop."
$PB -c "Delete :UIBackgroundModes" "$P" 2>/dev/null || true
$PB -c "Add :UIBackgroundModes array" "$P"
$PB -c "Add :UIBackgroundModes:0 string location" "$P"
$PB -c "Delete :CFBundleURLTypes" "$P" 2>/dev/null || true
$PB -c "Add :CFBundleURLTypes array" "$P"
$PB -c "Add :CFBundleURLTypes:0 dict" "$P"
$PB -c "Add :CFBundleURLTypes:0:CFBundleURLName string com.ridetogether.app" "$P"
$PB -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes array" "$P"
$PB -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes:0 string ridetogether" "$P"
$PB -c "Delete :ITSAppUsesNonExemptEncryption" "$P" 2>/dev/null || true
$PB -c "Add :ITSAppUsesNonExemptEncryption bool false" "$P"
echo "Info.plist updated."
