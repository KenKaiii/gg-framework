import type { PreviewStack } from "./agent";

// What the preview's start button says, and what it asks the window's GG to
// do, by how the project shows its UI.

export interface PreviewStart {
  /** The button's words. */
  label: string;
  /** How the request reads in the chat. */
  request: string;
  /** A line under the empty preview, or null. */
  note: string | null;
  /** What GG is asked to do. */
  prompt: string;
}

const OPEN =
  "in the background with run_in_background, wait until it prints its local address, then " +
  "open the live preview with the live_preview tool.";

// GG serves the real folders and reloads the page itself: no file server, no copies.
const SERVE =
  "call live_preview with `serve` set to the project folders that hold its pages and assets " +
  "(in lookup order). Never copy files somewhere else to serve them, and don't start a file " +
  "server. If the UI needs bundling, run the project's bundler in watch mode in the " +
  "background, writing into one of those folders. The preview updates itself as files change.";

type MobileStack = Extract<PreviewStack, { kind: "mobile" }>;

/** What's missing to show a phone app here, said plainly; null when nothing is. */
export function missingDeviceNote(stack: MobileStack): string | null {
  const t = stack.tools;
  if (!t) return null;
  const android = stack.framework === "Android";
  const ios = stack.framework === "iOS";
  if (android && !t.android)
    return "Android's adb isn't installed, so there's no emulator to show. Install Android Studio first.";
  if (ios && !t.ios) return "There's no iOS Simulator here: it needs a Mac with Xcode installed.";
  if (!android && !ios && !t.ios && !t.android)
    return "Neither Xcode's iOS Simulator nor Android's adb is installed, so there's no device to show.";
  if (!android && t.ios && !t.idb && (ios || !t.android))
    return "Without idb, the simulator shows here view only: you can't tap or pick on it.";
  return null;
}

const DEVICE_DONE =
  "then call live_preview with `device: true` so its screen shows in the preview. Never take " +
  "screenshots yourself to check it.";

function mobileStart(stack: MobileStack): PreviewStart {
  const t = stack.tools;
  // Without Xcode here (or for an Android app), it runs on an Android emulator.
  const android = stack.framework === "Android" || (t !== undefined && !t.ios && t.android);
  const device = android ? "an Android emulator" : "the iOS Simulator";
  const boot = android
    ? "Start an Android emulator if none is running (`emulator -list-avds`, then `emulator -avd <name>` with run_in_background) and wait until `adb devices` lists it."
    : "Boot an iPhone simulator if none is booted (`xcrun simctl list devices booted`; else `xcrun simctl boot <udid>` and `open -a Simulator`).";
  let run: string;
  switch (stack.framework) {
    case "Expo":
      run =
        `Start it with \`npx expo start ${android ? "--android" : "--ios"}\` with run_in_background, ` +
        `wait until the app is open on it, ${DEVICE_DONE} Fast Refresh updates it as files change.`;
      break;
    case "React Native":
      run =
        `Start Metro and the app (\`npx react-native ${android ? "run-android" : "run-ios"}\`) with ` +
        `run_in_background, wait until the app is open on it, ${DEVICE_DONE} Fast Refresh updates it as files change.`;
      break;
    case "Flutter":
      run =
        "Start `flutter run -d <its id>` with run_in_background and keep it running: GG sends it " +
        `\`r\` to hot reload after Dart files change. Wait until the app is running, ${DEVICE_DONE}`;
      break;
    default:
      run = android
        ? "Build, install and launch the app on it. Then call live_preview with `device: true` and " +
          "`rebuild` set to one command that rebuilds, reinstalls and relaunches it (e.g. " +
          "`./gradlew installDebug && adb shell am start -n <package>/<activity>`). GG runs it after " +
          "each change, so don't rebuild by hand afterwards. Never take screenshots yourself to check it."
        : "Build, install and launch the app on it. Then call live_preview with `device: true` and " +
          "`rebuild` set to one command that rebuilds, reinstalls and relaunches it on the booted " +
          "simulator (`xcodebuild … -destination 'id=<udid>' build && xcrun simctl install booted " +
          "<app> && xcrun simctl launch --terminate-running-process booted <bundle id>`). GG runs it " +
          "after each change, so don't rebuild by hand afterwards. Never take screenshots yourself to check it.";
  }
  return {
    label: android ? "Run on emulator" : "Run on simulator",
    request: `Run the ${stack.framework} app on ${device}`,
    note:
      missingDeviceNote(stack) ??
      `Its ${android ? "emulator" : "simulator"} screen shows here. Tap it to use the app, or pick a part to ask about.`,
    prompt: `This is a ${stack.framework} phone app; show it running on ${device}. ${boot} ${run}`,
  };
}

/** Pure: the start button for a project's stack (null: not known yet, a web app's wording). */
export function previewStart(stack: PreviewStack | null): PreviewStart {
  switch (stack?.kind) {
    case "mobile":
      return mobileStart(stack);
    case "native":
      return {
        label: "Build and run",
        request: `Build and run the ${stack.toolkit} app`,
        note: "It opens in its own window. Its build shows here, and GG rebuilds it after each change.",
        prompt:
          `This is a native ${stack.toolkit} desktop app: it opens its own window, not a web page. ` +
          "Work out one command that rebuilds it and relaunches it, closing the running copy first " +
          "(by its exact PID or app name, never a broad pattern). Run that command once to check it " +
          "works, then call live_preview with `rebuild` set to it. GG runs it after each change, so " +
          "don't rebuild by hand afterwards.",
      };
    case "cli":
      return {
        label: "Run it",
        request: "Run the command-line app",
        note: "Its output shows here, and it runs again after each change. Full-screen terminal apps don't show.",
        prompt:
          `This is a ${stack.language} command-line app. Pick one command that runs it on a small, ` +
          "representative example (arguments that show what it does, no interactive input), then " +
          "call live_preview with `run` set to that command. GG runs it now and after each change and " +
          "shows the output in the preview.",
      };
    case "desktop":
      return {
        label: "Preview its UI",
        request: `Preview the ${stack.shell} app's UI`,
        note: `Its ${stack.shell} windows show here as web pages. Anything that needs the desktop app won't work.`,
        prompt:
          `This is a ${stack.shell} desktop app: its windows are web pages. Show them in the live ` +
          "preview instead of launching the desktop app. If it has a frontend dev server, start " +
          `it in watch mode ${OPEN} Otherwise ${SERVE} Open the main window's page. Then tell ` +
          "me in a line or two what needs the desktop app and won't work in the preview.",
      };
    case "site":
      return {
        label: "Serve its pages",
        request: "Serve the pages",
        note: null,
        prompt: `This project is plain web pages with no dev server: ${SERVE}`,
      };
    default:
      return {
        label: "Start dev server",
        request: "Start the dev server",
        note: null,
        prompt:
          `Start the dev server that serves this project's UI in a browser, ${OPEN} An API ` +
          "server alone isn't enough. If it has no dev server but its pages are files in the " +
          "project, call live_preview with `serve` set to those folders instead (never copy " +
          "them). If its UI is web pages in a desktop app's windows, show those pages and tell " +
          "me what needs the desktop app. Only if it has no web UI at all, tell me that instead " +
          "of starting anything.",
      };
  }
}
