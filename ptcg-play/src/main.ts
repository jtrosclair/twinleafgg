import { enableProdMode } from '@angular/core';
import { platformBrowserDynamic } from '@angular/platform-browser-dynamic';

import { AppModule } from './app/app.module';
import { environment } from './environments/environment';
import { showNativeAppUpdate } from './app/shared/services/native-app-update';

if (environment.production) {
  enableProdMode();
}

const onDeviceReady = (callback: () => void) => {
  const hasCordova = !!(window as any).cordova;
  if (hasCordova) {
    document.addEventListener('deviceready', callback, false);
  } else {
    callback();
  }
};

onDeviceReady(() => {
  if (showNativeAppUpdate(window)) { return; }
  platformBrowserDynamic().bootstrapModule(AppModule)
    .catch(err => console.error(err));
});
