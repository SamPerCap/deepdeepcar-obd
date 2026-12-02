// Local entry point (resolved directly, no reliance on the `expo` package's
// own node_modules-relative path — that breaks under yarn workspaces
// hoisting, where node_modules/expo lives at the monorepo root, not inside
// this package). `registerRootComponent` calls AppRegistry.registerComponent
// and sets up the environment for both Expo Go and native builds.
// Debe ir PRIMERO: registra global.Buffer antes de que la app (y su código de
// protocolo BLE/UDS) se cargue. Sin esto el runtime lanza "Property 'Buffer'
// doesn't exist" al conectar (Hermes no trae el Buffer de Node).
import './src/polyfills';
import { registerRootComponent } from 'expo';
import App from './src/App';

registerRootComponent(App);
