// Local entry point (resolved directly, no reliance on the `expo` package's
// own node_modules-relative path — that breaks under yarn workspaces
// hoisting, where node_modules/expo lives at the monorepo root, not inside
// this package). `registerRootComponent` calls AppRegistry.registerComponent
// and sets up the environment for both Expo Go and native builds.
// Must come FIRST: registers global.Buffer before the app (and its BLE/UDS
// protocol code) loads. Without it the runtime throws "Property 'Buffer'
// doesn't exist" on connect (Hermes does not ship Node's Buffer).
import './src/polyfills';
import { registerRootComponent } from 'expo';
import App from './src/App';

registerRootComponent(App);
