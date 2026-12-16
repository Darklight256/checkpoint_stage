const fs = require("node:fs");
const file = "android/app/src/main/AndroidManifest.xml";
let xml = fs
  .readFileSync(file, "utf8")
  .replace('android:allowBackup="true"', 'android:allowBackup="false"');
for (const name of ["CAMERA", "ACCESS_BACKGROUND_LOCATION"])
  if (!xml.includes("android.permission." + name))
    xml = xml.replace(
      "</manifest>",
      '    <uses-permission android:name="android.permission.' +
        name +
        '" />\n</manifest>',
    );
fs.writeFileSync(file, xml);
