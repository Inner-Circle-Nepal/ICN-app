/**
 * Puts the ICN mark in the status bar while a recording plays.
 *
 * expo-audio's media notification (the player in the notification shade)
 * hard-codes Media3's generic round play icon as its small icon
 * (`media3_icon_circular_play`). An app's own resources replace a library's
 * of the same name when Android merges them, so this writes a drawable of
 * that name pointing at `notification_icon`, the white ICN mark that
 * expo-notifications generates from `assets/notification-icon.png`.
 *
 * Needs a new native build to take effect.
 */
const fs = require("fs");
const path = require("path");
const { withDangerousMod } = require("expo/config-plugins");

const XML = `<?xml version="1.0" encoding="utf-8"?>
<!-- Written by plugins/withMediaNotificationIcon.js: the ICN mark replaces Media3's play icon. -->
<bitmap xmlns:android="http://schemas.android.com/apk/res/android"
    android:src="@drawable/notification_icon" />
`;

module.exports = function withMediaNotificationIcon(config) {
  return withDangerousMod(config, [
    "android",
    async (cfg) => {
      const dir = path.join(cfg.modRequest.platformProjectRoot, "app", "src", "main", "res", "drawable");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "media3_icon_circular_play.xml"), XML);
      return cfg;
    },
  ]);
};
