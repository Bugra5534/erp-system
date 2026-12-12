export const APP_NAME = 'Atölye İzleme'
export const APP_FULL_NAME = 'Bütünleşik Atölye İzleme Sistemi'

/** Her sayfada gösterilen sabit etiket (spec §1.1, §2.1). */
export const PROTOTYPE_NOTICE =
  'Eğitim amaçlı prototip — gerçek üretim kararları için doğrulanmamıştır.'

/**
 * Girişteki hızlı demo butonları (spec §3.1). Üretim derlemesinde
 * `VITE_DEMO_LOGIN=false` ile kapatılır.
 */
export const DEMO_LOGIN_ENABLED = import.meta.env.VITE_DEMO_LOGIN !== 'false'
