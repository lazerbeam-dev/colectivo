import { createApp } from 'vue';
import App from './App.vue'
import '@fontsource/barlow/300'
import '@fontsource/barlow/400'
import '@fontsource/barlow/500'
import '@fontsource/barlow/600'
import '@fontsource/barlow/700'
// import './registerServiceWorker'
import router from './router'
import store from './store'
import i18n from './i18n'


i18n(createApp(App)).use(router).use(store).mount('#app')
