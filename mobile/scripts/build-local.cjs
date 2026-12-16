// Isolated Android build for a USB-connected test phone. No production host.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const env = {
  ...process.env,
  VITE_API_BASE: "http://127.0.0.1:3030",
  VITE_CHECKPOINT_LOCAL: "1",
};
const run = (bin, args, cwd = ".") =>
  execFileSync(bin, args, { cwd, env, stdio: "inherit" });
if (!fs.existsSync("android/app/build.gradle")) {
  run("npm", ["run", "build"]);
  run("npx", ["cap", "add", "android"]);
}
run("npm", ["run", "sync"]);
const build = "android/app/build.gradle";
const contents = fs.readFileSync(build, "utf8");
if (!contents.includes("// Checkpoint local build")) {
  fs.appendFileSync(
    build,
    `
// Checkpoint local build
if (project.hasProperty("checkpointLocal")) {
    android.buildTypes.debug.applicationIdSuffix = ".sandbox"
    android.sourceSets.debug.manifest.srcFile("src/checkpointLocal/AndroidManifest.xml")
    android.sourceSets.debug.res.srcDir("src/checkpointLocal/res")
}
`,
  );
}
const local = "android/app/src/checkpointLocal";
for (const [file, body] of Object.entries({
  "AndroidManifest.xml": `<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:networkSecurityConfig="@xml/local_transport"/></manifest>`,
  "res/xml/local_transport.xml": `<network-security-config><base-config cleartextTrafficPermitted="false"/><domain-config cleartextTrafficPermitted="true"><domain>127.0.0.1</domain></domain-config></network-security-config>`,
  "res/values/strings.xml": `<resources><string name="app_name">چک‌پوینت آزمایشی</string><string name="title_activity_main">چک‌پوینت آزمایشی</string></resources>`,
})) {
  const target = path.join(local, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, body);
}
run(
  "./gradlew",
  ["--max-workers=2", "-PcheckpointLocal", "assembleDebug"],
  "android",
);
