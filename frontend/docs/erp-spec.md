# erp-spec.md — Bütünleşik Atölye İzleme Sistemi (ERP-lite) Frontend Teknik Spesifikasyonu

> **Kaynaklar:** Ö1 = "Proje Önerisi" (Ödev 1, 07.11.2026) · Ö2 = "Proje Analizi ve Gereksinim Değerlendirmesi" (Ödev 2, 29.11.2026) · **[Karar]** = raporlarda olmayan veya çelişkili olup ön yüz sorumlusu tarafından 12.12.2026'da netleştirilen kural.
> Terminoloji çakışmalarında Ö2 esas alınır (ör. "Fire oranı", "Kullanım oranı", "Stok devir hızı").
> Gereksinim (R1–R19), fonksiyon (F1–F12), kural (V, M, C, Q) ve tehlike (H1–H12) kodları rapordakiyle aynıdır.
> **Teknoloji:** React + saf Tailwind CSS · açık/koyu tema · telefon / md tablet / masaüstü duyarlı web arayüzü. Native mobil uygulama kapsam dışıdır (Ö2 §8.1).
> **Dil [Karar]:** Bu sürümde arayüz yalnızca Türkçedir; İngilizce dil seçeneği yoktur.

---

## 1. Proje Özeti ve Kullanıcı Rolleri

### 1.1 Özet

- **Ürün:** Tarayıcıda çalışan web uygulaması + REST/JSON arka uç API (örnek: ASP.NET Core) + SQL Server Express. Yalnızca yazılım; donanım, gömülü yazılım, PLC bağlantısı yok (Ö2 §8.1).
- **Amaç:** Küçük bir üretim tesisinin planlamacısının **stok durumunu, makine kapasitesi yükünü ve 5 ana KPI'yı** tek, güncel ve güvenilir bir görünümde, net uyarılarla ve az veri girişi eforuyla izlemesi.
- **Üç çekirdek modül:** Stok (uyarılı) → Kapasite yükü → KPI'lar. Geliştirme önceliği bu sıradadır; ardından roller, CSV içe aktarma ve iyileştirme (Ö1 §4). Ön yüzde önce stok ekranları (Ö2 RK6).
- **Kapsam dışı (ekran tasarlanmaz):** muhasebe ve bordro, satın alma ve tedarikçi portalları, tam MRP, doğrudan makine/PLC bağlantısı, native mobil uygulama, çoklu tesis (Ö2 §8.1). Satın alma personeli ve müşteriler kullanıcı değildir.
- **Ön yüz kuralı:** Tüm hesaplamalar (bakiye, ROP, yük, KPI) yalnızca sunucuda yapılır; ön yüz yalnızca sonucu gösterir. Bakiye asla istemcide hesaplanıp geri yazılmaz (Ö2 §6.1, §8.2).
- **Sabit etiket:** Her sayfada "Eğitim amaçlı prototip — gerçek üretim kararları için doğrulanmamıştır" (Ö2 §4.1).
- **Karar destek notu ve veri yaşı:** Panoda "karar destek" notu ve verinin son güncelleme zamanı gösterilir (Ö2 H7).
- **Kullanılabilirlik hedefi:** Eğitimsiz 10 kullanıcıdan ≥ 8'i şu 5 görevi toplam 5 dk içinde bitirmeli: makbuz (stok girişi) kaydetmek, az stoklu bir ürün bulmak, en çok yüklü makineyi belirlemek, OEE okumak, raporu dışa aktarmak (Ö1 kriter 6, R7).

### 1.2 Kullanıcı Rolleri [Karar: 4 ayrı rol]

| Rol kodu         | Etiket         | Kullanım ortamı (Ö2 §3.1)                               | Ana görevler                                                                                     | Kapsam önceliği |
| ---------------- | -------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | --------------- |
| `planlamaci`     | Planlamacı     | Masaüstü PC, ofis                                       | Pano, stok/yük/KPI kontrolü, sipariş girişi, üretime verme, ana veri, CSV içe aktarma            | Zorunlu         |
| `yonetici`       | Yönetici       | Masaüstü PC, ofis                                       | Planlamacının tüm yetkileri + onay kararı, eşik parametreleri, kullanıcı yönetimi, denetim kaydı | Zorunlu         |
| `depo_sorumlusu` | Depo Sorumlusu | Depo yanında ortak terminal, ayakta, eldivenli olabilir | Stok girişi/çıkışı, mamul girişi, teslim                                                         | Zorunlu         |
| `vardiya_amiri`  | Vardiya Amiri  | Hat yanında PC veya tablet, gürültülü ortam             | Vardiya sonunda üretim kaydı (çalışma süresi, adetler, duruş)                                    | Olmalı          |

### 1.3 Yetki Matrisi (Görüntüleme / Ekleme / Düzenleme / Silme / Onay)

Gösterim: **V** Görüntüleme · **E** Ekleme · **D** Düzenleme · **S** Silme · **O** Onay · ❌ erişim yok · ➖ API sözleşmesinde netleşecek (Bölüm 6). Kaynak: Ö2 Tablo 8.3 + [Karar].

| Fonksiyon / Ekran                                            | Planlamacı            | Yönetici    | Depo Sorumlusu              | Vardiya Amiri                        |
| ------------------------------------------------------------ | --------------------- | ----------- | --------------------------- | ------------------------------------ |
| **Pano**                                                     | V (3 panel)           | V (3 panel) | V (yalnızca stok paneli)    | V (yalnızca makine paneli)           |
| **Stok Bakiyeleri / ROP Altındaki Kalemler / İşlem Defteri** | V                     | V           | V                           | ❌                                   |
| **Stok işlemi** (giriş, çıkış, mamul girişi, teslim)         | V                     | V           | V, E                        | ❌                                   |
| Stok işlemi düzeltme                                         | ❌                    | ❌          | E (yalnızca **ters kayıt**) | ❌                                   |
| Stok işlemi düzenleme / silme                                | ❌ (silme yok, Ö2 H1) | ❌          | ❌                          | ❌                                   |
| **Kapasite** (makine-hafta yükü)                             | V                     | V           | ❌                          | V                                    |
| **Üretim kaydı**                                             | V                     | V           | ❌                          | V, E                                 |
| Üretim kaydı düzenleme / silme                               | ➖                    | ➖          | ❌                          | ➖                                   |
| **KPI**                                                      | V                     | V           | ❌                          | ❌ (yalnızca panodaki makine paneli) |
| **Sipariş girişi**                                           | V, E                  | V, E        | ❌                          | ❌                                   |
| **Üretime verme**                                            | E (aksiyon)           | E (aksiyon) | ❌                          | ❌                                   |
| Sipariş düzenleme / silme                                    | ➖                    | ➖          | ❌                          | ❌                                   |
| **Onay kararı** (Onayla / Taşı / Beklet / Reddet)            | ❌                    | **O**       | ❌                          | ❌                                   |
| **Ana veri** (kalem, makine, vardiya takvimi)                | V, E, D               | V, E, D     | ❌                          | ❌                                   |
| Ana veri silme                                               | ➖                    | ➖          | ❌                          | ❌                                   |
| **Uyarılar** görüntüleme                                     | V (tümü)              | V (tümü)    | V (yalnızca stok uyarıları) | V (yalnızca kapasite uyarıları)      |
| Uyarıyı "görüldü" işaretleme                                 | ✅                    | ✅          | ❌                          | ❌                                   |
| **CSV içe aktarma**                                          | E                     | E           | ❌                          | ❌                                   |
| **Rapor dışa aktarma (CSV)**                                 | ✅ (yetkili tablolar) | ✅          | ✅ (stok tabloları)         | ✅ (makine/üretim tabloları)         |
| **Eşik parametreleri**                                       | ❌                    | V, D        | ❌                          | ❌                                   |
| **Kullanıcılar ve roller**                                   | ❌                    | V, E, D, S  | ❌                          | ❌                                   |
| **Denetim kaydı**                                            | ❌                    | V           | ❌                          | ❌                                   |

Kurallar:

- Ön yüz izinsiz menü öğesini ve butonu **gizler**; sunucu da her isteği oturum ve rol denetiminden geçirir (R9, R17, H5). Doğrudan URL ile izinsiz route'a girilirse "Bu sayfaya erişim yetkiniz yok" ekranı gösterilir ve `/pano`ya dönüş linki verilir.
- Kalite uyarılarının depo sorumlusu/vardiya amiri tarafından görülmesi: kalite işareti üretim modülüne ait olduğundan vardiya amiri **kendi makine paneli kapsamında** görebilir; depo sorumlusu görmez. (Rol-modül eşlemesinden türetilmiştir.)
- R9 testi bu matristen ≥ 10 kontrol seçer.

---

## 2. Uygulama İskeleti ve Navigasyon

### 2.1 Genel düzen

- **Üst çubuk:** Uygulama adı · dönem seçici (Başlangıç / Bitiş, gg.aa.yyyy) · "Son güncelleme" zamanı · tema değiştirici (Açık / Koyu) · kullanıcı adı + rol etiketi · Çıkış.
- **Sol menü:** Yalnızca rolün erişebildiği öğeler listelenir (R9).
- **Alt şerit (her sayfada):** "Eğitim amaçlı prototip — gerçek üretim kararları için doğrulanmamıştır."
- **Navigasyon kuralı:** Her ayrıntıya panodan **en fazla iki tıkla** ulaşılır (Ö2 §3.2).
- **Açılış ekranı [Karar]:** Girişten sonra tüm roller `/pano`ya yönlenir; pano rol bazlı panelleri gösterir.
- **Tema:** Tailwind `dark:` varyantı, `<html>` üzerindeki `dark` sınıfıyla yönetilir; seçim tarayıcıda saklanır, ilk açılışta sistem tercihi kullanılır. Kontrast ≥ 4,5:1 **her iki temada** ayrı denetlenir (R13).

### 2.2 Menü ve route'lar

| Ana menü          | Alt menü               | Route                       | Roller                              | İlgili API                     |
| ----------------- | ---------------------- | --------------------------- | ----------------------------------- | ------------------------------ |
| —                 | Giriş                  | `/giris`                    | Herkes (oturumsuz)                  | Kimlik doğrulama (Bölüm 6)     |
| **Pano**          | —                      | `/pano`                     | Tümü                                | `GET /api/dashboard?from=&to=` |
| **Stok**          | Stok Bakiyeleri        | `/stok`                     | Planlamacı, Yönetici, Depo          | Bölüm 6                        |
|                   | ROP Altındaki Kalemler | `/stok/rop-alti`            | Planlamacı, Yönetici, Depo          | Bölüm 6                        |
|                   | Stok İşlemi Gir        | `/stok/islem/yeni`          | Depo                                | `POST /api/stock-tx`           |
|                   | Stok İşlem Defteri     | `/stok/islemler`            | Planlamacı, Yönetici, Depo          | Bölüm 6                        |
| **Siparişler**    | Sipariş Listesi        | `/siparisler`               | Planlamacı, Yönetici                | `/api/orders`                  |
|                   | Yeni Sipariş           | `/siparisler/yeni`          | Planlamacı, Yönetici                | `POST /api/orders`             |
|                   | Sipariş Detayı         | `/siparisler/:id`           | Planlamacı, Yönetici                | `/api/orders`                  |
|                   | Karar Bekleyenler      | `/siparisler/karar`         | Yönetici                            | `/api/orders`                  |
| **Kapasite**      | Makine-Hafta Yükü      | `/kapasite`                 | Planlamacı, Yönetici, Vardiya Amiri | `/api/dashboard`               |
| **Üretim**        | Üretim Kaydı Gir       | `/uretim/yeni`              | Vardiya Amiri                       | Bölüm 6                        |
|                   | Üretim Kayıtları       | `/uretim`                   | Planlamacı, Yönetici, Vardiya Amiri | Bölüm 6                        |
| **KPI**           | KPI Özeti              | `/kpi`                      | Planlamacı, Yönetici                | `/api/dashboard`               |
| **Uyarılar**      | Uyarı Listesi          | `/uyarilar`                 | Tümü (rol kapsamına göre süzülür)   | `/api/alerts`                  |
| **Veri Aktarımı** | CSV İçe Aktarma        | `/aktarim/ice`              | Planlamacı, Yönetici                | `/api/import`                  |
|                   | Rapor Dışa Aktarma     | `/aktarim/disa`             | Tümü                                | `/api/export`                  |
| **Ana Veri**      | Kalemler               | `/ana-veri/kalemler`        | Planlamacı, Yönetici                | Bölüm 6                        |
|                   | Makineler              | `/ana-veri/makineler`       | Planlamacı, Yönetici                | Bölüm 6                        |
|                   | Vardiya Takvimi        | `/ana-veri/vardiya-takvimi` | Planlamacı, Yönetici                | Bölüm 6                        |
| **Yönetim**       | Eşik Parametreleri     | `/yonetim/parametreler`     | Yönetici                            | Bölüm 6                        |
|                   | Kullanıcılar ve Roller | `/yonetim/kullanicilar`     | Yönetici                            | Bölüm 6                        |
|                   | Denetim Kaydı          | `/yonetim/denetim-kaydi`    | Yönetici                            | Bölüm 6                        |
| —                 | Yetkisiz Erişim        | `/yetkisiz`                 | —                                   | —                              |

### 2.3 Duyarlı düzen [Karar]

| Kırılım                                | Tailwind   | Menü                        | Tablolar                                                                            | Formlar                                                                                        |
| -------------------------------------- | ---------- | --------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| **Telefon** (< 768 px)                 | varsayılan | Çekmece sidebar (hamburger) | Yoğun tablolarda **kart görünümü** veya yatay kaydırma; sayfada **yatay taşma yok** | Tek sütun                                                                                      |
| **Tablet** (768–1023 px, saha/vardiya) | `md:`      | Çekmece sidebar             | Yatay kaydırılabilir (`overflow-x-auto`)                                            | Depo ve üretim formlarında **min 44 px** dokunmatik butonlar (`min-h-11`), büyük sayı alanları |
| **Masaüstü** (≥ 1024 px)               | `lg:`      | Daraltılabilir sol sidebar  | Geniş tablolar                                                                      | Gerekirse çok sütun                                                                            |

- Tıklama alanları her yerde **≥ 24 × 24 px**; depo ve vardiya (saha) ekranlarında **44 px** (R13).

---

## 3. Modül Bazlı Ekran Spesifikasyonları

### Ortak UI kuralları

- Gövde metni **≥ 14 px** (`text-sm` ve üstü); kontrast **≥ 4,5:1** (R13).
- Sayılar **sağa hizalı** (`text-right tabular-nums`), her miktarın yanında **birim** (Ö2 §3.2).
- **Biçim [Karar]:** Ondalık virgül, binlik ayırıcı nokta, tarih **gg.aa.yyyy** (`Intl.NumberFormat('tr-TR')`).
  - Yüzdeler **1 ondalık**: %72,3
  - ROP ve stok devir hızı **2 ondalık**: 60,82 · 4,25 kez
  - Adetler **tam sayı**; ondalıklı birimlerde (kg, m vb.) **en fazla 2 ondalık**
- Durum ve uyarılar **simge + metin + renk** ile gösterilir; hiçbir bilgi yalnızca renkle verilmez (R13, Bölüm 4.4).
- Her kayıtta **kaydeden kullanıcı ve zaman** görünür; eşzamanlı yazma çakışmasında anlaşılır mesaj (Ö2 §3.2).
- Geçersiz girişte alan altında açık hata mesajı; **hiçbir şey kaydedilmez** (R8).
- Ekran yükleme ≤ **3 s** (10.000 işlem kaydıyla) (R6).
- Arka uç hazır olana kadar I1 tanımına uyan **mock veri kaynağı** kullanılır (Ö2 §8.2); mock veri Bölüm 4.1'deki çözümlü örnekleri içermelidir.
- **Grafikler [Karar]:** Kapasite ısı haritası saf Tailwind tablo/grid ile; grafik gereken yerlerde saf SVG veya Chart.js.

### 3.1 Giriş

- **Amaç:** Kullanıcı doğrulama ve rol yetkilerinin yüklenmesi (F11).
- **Form alanları [Karar]:**

| Alan          | Tip      | Zorunlu | Validasyon |
| ------------- | -------- | ------- | ---------- |
| Kullanıcı adı | text     | Evet    | Boş olamaz |
| Parola        | password | Evet    | Boş olamaz |

- **Aksiyonlar:** Giriş Yap. Hatalı girişte "Kullanıcı adı veya parola hatalı" mesajı.
- **Opsiyonel (prototip testi):** 4 rol için hızlı seçim butonları (Planlamacı / Yönetici / Depo Sorumlusu / Vardiya Amiri) — takma adlı test hesaplarını doldurur (Ö2 §4.2). Üretim derlemesinde kapatılabilir olmalı.
- **Sonrası:** `/pano`. Oturumsuz istekler sunucuda reddedilir (R17); oturum düşerse `/giris`e yönlenir.

### 3.2 Pano

- **Amaç:** Planlamacının her gün sorduğu **üç soruyu üç panelde** yanıtlamak: _Ne eksik? Hangi makine aşırı yüklü? Hangi KPI sapıyor?_ (Ö2 §3.2)
- **Rol görünümü:** Planlamacı ve Yönetici üç paneli; Depo Sorumlusu yalnızca **Stok panelini**; Vardiya Amiri yalnızca **Makine panelini** görür.
- **Üst KPI kartları (Planlamacı, Yönetici):** OEE (A, P, Q alt değerleriyle) · Kullanım oranı · Fire oranı · Stok devir hızı · Zamanında teslim.
  - Her kart: değer · **formül** (bilgi simgesi/tooltip) · **dönem** · **son güncelleme** (Ö2 §3.2).
  - Eksik veride değer yerine slate **"Hesaplanamaz"** badge'i (R18).
  - KPI'lar makine düzeyindedir; operatör adı gösterilmez (H8).
- **Panel 1 – Stok (Ne eksik?):** ROP'ta veya altındaki kalemler (uyarılardan bağımsız liste, H2): Kalem kodu · Kalem adı · Bakiye · ROP · Durum badge'i (Düşük Stok / Kritik). Kritik (bakiye = 0) satırlar üstte.
- **Panel 2 – Makine (Hangi makine aşırı yüklü?):** Makine × hafta yük ısı haritası (mini); > %100 rose, %85–100 amber; **dönemin en yüklü makinesi** "En Yüklü" etiketiyle vurgulu (R4).
- **Panel 3 – KPI (Hangi KPI sapıyor?):** KPI kartları + kalite işareti çıkan siparişler (fire > %5).
- **Ek:** "Karar destek" notu · veri yaşı · görülmemiş uyarı sayısı (Uyarılar'a link).
- **Filtre:** Dönem (`from`, `to`).
- **Aksiyonlar:** Panel tablosunu CSV dışa aktar (R12; ekrandaki değerlerle aynı) · ayrıntıya git.

### 3.3 Stok Bakiyeleri

- **Amaç:** Kalem bazında güncel bakiye ve ROP durumu (F4, F5).
- **Tablo sütunları:**

| Sütun                    | Veri tipi         | Biçim / not                                     |
| ------------------------ | ----------------- | ----------------------------------------------- |
| Kalem Kodu               | string            | ör. `ITM001`                                    |
| Kalem Adı                | string            |                                                 |
| Birim                    | string            |                                                 |
| Güncel Bakiye            | number            | Sunucudan; açılış + girişler − çıkışlar (R1)    |
| ROP                      | number            | 2 ondalık (R2)                                  |
| Durum                    | badge             | Normal / Düşük Stok / Kritik                    |
| Önerilen Sipariş Miktarı | number            | EOQ, yalnızca bakiye ≤ ROP iken (R15, Olabilir) |
| Son İşlem                | string + datetime | kullanıcı · gg.aa.yyyy ss:dd                    |

- **Arama / filtre:** Kalem **kod veya adla** arama; Durum filtresi (Tümü / Normal / Düşük Stok / Kritik).
- **Telefon:** Kart görünümü (kod + ad başlık, bakiye/ROP büyük sayı, durum badge'i).
- **Aksiyonlar:** Stok İşlemi Gir (yalnızca Depo) · CSV Dışa Aktar · satırdan İşlem Defteri'ne (kalem filtreli) git.

### 3.4 Stok İşlemi Gir (Giriş / Çıkış / Mamul Girişi / Teslim)

- **Amaç:** Depo sorumlusunun kısa formla işlem kaydetmesi (F1).
- **Ekran:** Saha ekranı → `min-h-11` butonlar, büyük sayı alanı; **≤ 6 alan**; formdan çıkılırsa girilen veri **taslak olarak korunur** (Ö2 §3.2).
- **Form alanları** (`POST /api/stock-tx {itemCode, qty, kind, date}`):

| Alan                | Tip                                | Zorunlu                  | Validasyon                                                    |
| ------------------- | ---------------------------------- | ------------------------ | ------------------------------------------------------------- |
| İşlem Türü (`kind`) | segment/buton grubu                | Evet                     | Giriş · Çıkış · Mamul Girişi · Teslim (değer listesi Bölüm 6) |
| Kalem (`itemCode`)  | arama destekli seçim (kod veya ad) | Evet                     | Tanımlı kalem; bilinmeyen kod reddedilir                      |
| Miktar (`qty`)      | number                             | Evet                     | > 0; adet birimlerinde tam sayı                               |
| Tarih (`date`)      | date                               | Evet                     | Gelecek tarih reddedilir                                      |
| Sipariş             | seçim                              | Mamul Girişi / Teslim'de | ilgili durumdaki siparişler (STOKTA / ÜRETİMDE)               |
| Teslim Tarihi       | date                               | Teslim'de                | Gelecek tarih reddedilir                                      |

- **Kaydetmeden önce:** **Yeni bakiye önizlemesi** ("Mevcut 120 adet → Yeni 95 adet"); değer sunucudan alınır.
- **Kayıt sonrası:** Yeni bakiye ve varsa üretilen uyarı (amber/rose badge) gösterilir; uyarı kayıttan ≤ 5 s içinde (R3).
- **Kural:** Mamul stoğuna yalnızca **sağlam adet** girilir (Ö2 Tablo 2.1).
- **Aksiyonlar:** Kaydet · Vazgeç. Düzenleme ve silme yok; düzeltme **Ters Kayıt** ile (İşlem Defteri'nden).

### 3.5 Stok İşlem Defteri

- **Sütunlar:** Tarih (date) · Kalem Kodu · Kalem Adı · İşlem Türü (badge) · Miktar (number + birim) · Kaydeden · Kayıt Zamanı (datetime).
- **Filtreler:** Dönem · Kalem (kod/ad) · İşlem Türü.
- **Aksiyonlar:** Ters Kayıt (Depo; onay diyaloğu ile, aynı miktarda karşı işlem oluşturur) · CSV Dışa Aktar.

### 3.6 ROP Altındaki Kalemler

- **Amaç:** Uyarılardan bağımsız, bakiyesi ≤ ROP olan kalemler (H2). Görev: "az stoklu bir ürün bulmak".
- **Sütunlar:** Kalem Kodu · Kalem Adı · Güncel Bakiye · ROP · Durum (Düşük Stok / Kritik) · Önerilen Sipariş Miktarı · Uyarı Zamanı.
- **Sıralama:** Kritik önce, sonra bakiye/ROP oranı artan.
- **Aksiyonlar:** CSV Dışa Aktar. (Satın alma siparişi oluşturma kapsam dışı.)

### 3.7 Siparişler

- **Amaç:** Sipariş girmek, V/M/C kurallarından geçirmek, onay ve durum akışını izlemek (F8, Şekil 2.1).
- **Liste sütunları:**

| Sütun         | Veri tipi                                                           |
| ------------- | ------------------------------------------------------------------- |
| Sipariş No    | string                                                              |
| Ürün          | string                                                              |
| Miktar        | number + birim                                                      |
| Termin        | date                                                                |
| Makine        | string                                                              |
| Hafta         | number                                                              |
| Durum         | badge (Bölüm 4.4)                                                   |
| İşaretler     | Malzeme Yetersiz · Yük Uyarısı · Aşırı Yük · Kalite İşareti (badge) |
| Teslim Tarihi | date                                                                |
| Son Geçiş     | kullanıcı · datetime                                                |

- **Filtreler:** Durum · Makine · Hafta · Termin aralığı · Sipariş No / Ürün arama.
- **Yeni Sipariş formu** (Şekil 2.1, P1):

| Alan   | Tip                  | Zorunlu | Validasyon (Kural V, R8)         |
| ------ | -------------------- | ------- | -------------------------------- |
| Ürün   | arama destekli seçim | Evet    | Tanımlı ürün                     |
| Miktar | number               | Evet    | > 0, tam sayı                    |
| Termin | date                 | Evet    | Geçmişte olamaz                  |
| Makine | seçim                | Evet    | Tanımlı makine                   |
| Hafta  | seçim                | Evet    | Vardiya takviminde tanımlı hafta |

- **Kayıt sonrası sonuç kutusu:**
  - V başarısız → mesajla reddedilir, kaydedilmez.
  - M başarısız → **KARAR_BEKLIYOR** + "Malzeme Yetersiz" (rose); malzeme ROP'ta/altındaysa düşük stok uyarısı.
  - C: %85–100 → amber "Yük Uyarısı" (onayı engellemez); > %100 → **KARAR_BEKLIYOR** + rose "Aşırı Yük".
  - Hepsi geçerse → **ONAYLANDI** (planlamacı adına otomatik).
- **Sipariş Detayı:** Alanlar + işaretler + **Durum Geçiş Kaydı** tablosu: Önceki Durum · Yeni Durum · Kullanıcı · Zaman · Gerekçe (R10).
- **Aksiyonlar:**
  - **Üretime Ver** (Planlamacı, Yönetici; yalnızca ONAYLANDI) → ÜRETİME VERİLDİ; malzeme stok çıkışıyla düşülür.
  - **Karar Ver** (yalnızca Yönetici; yalnızca KARAR_BEKLIYOR) → Bölüm 3.8.
  - CSV Dışa Aktar.
  - İzin verilmeyen geçiş butonları gösterilmez; sunucu da reddeder (R10).

### 3.8 Karar Bekleyenler (yalnızca Yönetici)

- **Amaç:** M veya C kuralını geçemeyen siparişlerin karar kuyruğu.
- **Sütunlar:** Sipariş No · Ürün · Miktar · Termin · Makine · Hafta · Başarısız Kural (Malzeme Yetersiz / Aşırı Yük) · Makine-Hafta Yükü % · Gereken Malzeme / Serbest Stok.
- **Karar formu:**

| Alan        | Tip                                                              | Zorunlu        | Not                         |
| ----------- | ---------------------------------------------------------------- | -------------- | --------------------------- |
| Karar       | radyo: Onayla · Başka Hafta veya Makineye Taşı · Beklet · Reddet | Evet           |                             |
| Yeni Hafta  | seçim                                                            | Taşı seçilirse |                             |
| Yeni Makine | seçim                                                            | Taşı seçilirse |                             |
| Gerekçe     | textarea                                                         | Evet           | Boş olamaz (Tablo 2.1, R10) |

- **Sonuç:** Onayla / Taşı → ONAYLANDI · Beklet → BEKLEMEDE · Reddet → İPTAL.

### 3.9 Kapasite (Makine-Hafta Yükü)

- **Amaç:** Makine × hafta yükü, darboğaz işareti (F6, R4). Görev: "en çok yüklü makineyi belirlemek".
- **Üst KPI kartları:** En Yüklü Makine (dönem ortalaması) · Aşırı Yüklü Makine-Hafta Sayısı · Yük Uyarısındaki Makine-Hafta Sayısı.
- **Isı haritası (saf Tailwind grid):** Satır = makine, sütun = hafta, hücre = yük % + simge; renk Bölüm 4.4.
- **Detay tablosu:**

| Sütun               | Veri tipi                               |
| ------------------- | --------------------------------------- |
| Makine              | string                                  |
| Hafta               | number                                  |
| Planlı Saat         | number (saat)                           |
| Planlı Duruş        | number (saat)                           |
| Kullanılabilir Saat | number                                  |
| Gereken Saat        | number                                  |
| Yük %               | number (1 ondalık)                      |
| Durum               | badge: Normal / Yük Uyarısı / Aşırı Yük |

- **Filtreler:** Dönem / hafta · Makine.
- **Aksiyonlar:** Hücreye tıkla → o makine-haftanın siparişleri (Planlamacı, Yönetici) · CSV Dışa Aktar.

### 3.10 Üretim Kaydı

- **Amaç:** Vardiya amirinin vardiya sonunda üretim verisi girmesi (F1 → F7). Saha ekranı: `min-h-11`, büyük sayı alanları, **≤ 6 alan**, taslak koruma.
- **Form alanları:**

| Alan                | Tip    | Zorunlu           | Validasyon                                     |
| ------------------- | ------ | ----------------- | ---------------------------------------------- |
| Makine              | seçim  | Evet              | Tanımlı makine                                 |
| Tarih               | date   | Evet              | Gelecek tarih reddedilir                       |
| Çalışma Süresi (dk) | number | Evet              | ≥ 0                                            |
| Toplam Adet         | number | Evet              | Tam sayı, ≥ 0                                  |
| Sağlam Adet         | number | Evet              | Tam sayı, 0 ≤ sağlam ≤ toplam                  |
| Duruş (dk)          | number | Hayır             | ≥ 0                                            |
| Sipariş             | seçim  | Hayır **[Karar]** | Q kuralı için; ÜRETİMDE durumundaki siparişler |

- **Hurda Adet [Karar]:** Ayrı girilmez; formda salt-okunur **(Toplam − Sağlam)** olarak gösterilir.
- **Kural:** Operatör kimliği saklanmaz (H8).
- **Liste sütunları:** Tarih · Makine · Sipariş · Çalışma Süresi · Toplam Adet · Sağlam Adet · Hurda Adet · Fire % · Duruş · Kaydeden · Kayıt Zamanı.
- **Aksiyonlar:** Kaydet · CSV Dışa Aktar.

### 3.11 KPI

- **Amaç:** 5 KPI'yı formül ve dönemiyle göstermek (F7, R5, R18). Görev: "OEE okumak".
- **KPI kartları:** OEE (+ Kullanılabilirlik, Performans, Kalite) · Kullanım Oranı · Fire Oranı · Stok Devir Hızı · Zamanında Teslim; her kartta formül, dönem, son güncelleme; eksik veride "Hesaplanamaz".
- **Makine tablosu:** Makine · Planlı Süre (dk) · Çalışma Süresi (dk) · İdeal Çevrim Süresi (dk/adet) · Toplam Adet · Sağlam Adet · Kullanılabilirlik % · Performans % · Kalite % · OEE % · Kullanım Oranı %.
- **Filtreler:** Dönem · Makine.
- **Grafik:** Makine bazlı OEE çubuk grafiği (SVG veya Chart.js).
- **Aksiyonlar:** CSV Dışa Aktar.

### 3.12 Uyarılar

- **Amaç:** Düşük stok, kapasite ve kalite uyarılarını izlemek (F9, R3, R19).
- **Rol kapsamı [Karar]:** Planlamacı ve Yönetici tüm uyarıları; Depo Sorumlusu stok uyarılarını; Vardiya Amiri kapasite (ve kendi makine paneli kapsamındaki kalite) uyarılarını görür.
- **Sekmeler:** **Aktif** · **Görüldü** (görülen uyarılar ayrı listede, R19).
- **Sütunlar:** Zaman Damgası · Tür (Düşük Stok / Kapasite / Kalite) · Düzey (Uyarı / Kritik badge) · Kalem / Makine / Sipariş · Mesaj · Görüldü (kim, ne zaman).
- **Kurallar:** Kalem bazında gruplanır; eşik geçişi başına tek uyarı; yalnızca iki düzey (Ö2 §3.2).
- **Filtreler:** Tür · Düzey.
- **Aksiyonlar:** **Görüldü Olarak İşaretle** (yalnızca Planlamacı, Yönetici) · ilgili kayda git.

### 3.13 CSV İçe Aktarma (Planlamacı, Yönetici)

- **Biçim:** UTF-8, başlık satırı, sabit sütunlar, ";" veya "," ayırıcı, gg.aa.yyyy tarih (I3).
- **Akış:** Veri türü seç → dosya seç → **önizleme** (ilk satırlar + hatalı satırlar) → hatalı satırlar **satır numarasıyla** → İçe Aktar → gerekirse **Geri Al** (H6).
- **Hata tablosu:** Satır No · Alan · Hata Mesajı.
- **Performans:** 1.000 satır ≤ 30 s (R11). Dosya boyut ve biçim sınırı uygulanır (H11).

### 3.14 Rapor Dışa Aktarma

- **Form:** Tablo (rolün yetkili olduğu tablolar) · Dönem (Başlangıç / Bitiş).
- **Kural:** Değerler ekrandakiyle **%100 aynı** (R12); eksik veri KPI'da "hesaplanamaz" yazılır (R18). Biçim yalnızca CSV.

### 3.15 Ana Veri — Kalemler

- **Sütunlar / form alanları:**

| Alan                                      | Tip                             | Zorunlu       | Validasyon / not                        |
| ----------------------------------------- | ------------------------------- | ------------- | --------------------------------------- |
| Kalem Kodu                                | string                          | Evet          | Benzersiz (ör. `ITM001`)                |
| Kalem Adı                                 | string                          | Evet          |                                         |
| Birim                                     | seçim                           | Evet          |                                         |
| Açılış Bakiyesi                           | number                          | Evet          | ≥ 0                                     |
| Günlük Ortalama Talep (birim/gün) [Karar] | number                          | Evet          | ≥ 0                                     |
| Talep Standart Sapması (σd)               | number                          | Evet          | ≥ 0                                     |
| Tedarik Süresi (gün) [Karar]              | number                          | Evet          | > 0                                     |
| Hizmet Düzeyi                             | %                               | Evet          | Varsayılan %95 (z = 1,65)               |
| Birim Malzeme Tüketimi                    | ürün → malzeme · miktar listesi | Mamuller için | Tek seviyeli basit ürün ağacı (Kural M) |

- Hesaplanan salt-okunur alan: **ROP** (2 ondalık, sunucudan).
- Ek alanlar (kalem tipi, birim değer, EOQ girdileri) → Bölüm 6.

### 3.16 Ana Veri — Makineler

- **Alanlar:** Makine Kodu (`M1`…, benzersiz) · Makine Adı · İdeal Çevrim Süresi (dk/adet) · Planlanmış İşlem Süresi (saat/adet).
- Bu sürelerin makineye mi ürün-makine çiftine mi bağlı olacağı → Bölüm 6.

### 3.17 Ana Veri — Vardiya Takvimi

- **Alanlar:** Makine · Hafta · Planlı Saat (ör. 5 gün × 2 vardiya × 8 saat = 80) · Planlı Duruş (saat).
- **Validasyon:** Planlı Duruş ≤ Planlı Saat; makine + hafta benzersiz.

### 3.18 Yönetim — Eşik Parametreleri (yalnızca Yönetici)

- Eşikler yönetici tarafından değiştirilebilir parametrelerdir (Ö2 §2.2).

| Parametre                 | Varsayılan     | Kaynak     |
| ------------------------- | -------------- | ---------- |
| Kapasite uyarı alt sınırı | %85            | Ö2 Kural C |
| Kapasite kritik sınırı    | %100           | Ö2 Kural C |
| Fire uyarı sınırı         | %5             | Ö2 Kural Q |
| Fire kritik sınırı        | %10            | [Karar]    |
| Varsayılan hizmet düzeyi  | %95 (z = 1,65) | Ö2 R2      |

- Değişiklik denetim kaydına yazılır (R14).

### 3.19 Yönetim — Kullanıcılar ve Roller (yalnızca Yönetici)

- **Tablo:** Kullanıcı Adı · Rol (badge) · Oluşturulma Zamanı.
- **Form:** Kullanıcı Adı (zorunlu, benzersiz) · Rol (4 rolden biri, zorunlu) · Parola (yalnızca oluşturma/sıfırlamada; sunucuda tuzlanmış özet olarak saklanır, R17).
- **Aksiyonlar:** Ekle · Düzenle · Sil. Prototipte takma adlı test hesapları; kişisel veri işlenmez (Ö2 §4.2).

### 3.20 Yönetim — Denetim Kaydı (yalnızca Yönetici; R14, Olabilir)

- **Sütunlar:** Zaman · Kullanıcı · İşlem (Ekleme / Güncelleme) · Varlık · Kayıt No.
- **Filtreler:** Dönem · Kullanıcı · Varlık.

---

## 4. Kritik İş Kuralları ve Uyarılar

### 4.1 Hesaplamalar (yalnızca sunucuda)

| Hesap                    | Formül                                                                                                                                      | Kaynak           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| Stok bakiyesi            | açılış bakiyesi + girişler − çıkışlar                                                                                                       | R1               |
| Yeniden sipariş noktası  | ROP = d · L + z · σd · √L — d: **günlük** ortalama talep (birim/gün), L: tedarik süresi (**gün**) [Karar], z hizmet düzeyinden (%95 → 1,65) | R2               |
| Önerilen sipariş miktarı | EOQ = √(2DS/H)                                                                                                                              | R15 (Olabilir)   |
| Kullanılabilir saat      | planlı saat − planlı duruş                                                                                                                  | R4               |
| Gereken saat             | Σ (sipariş miktarı × planlanmış işlem süresi)                                                                                               | Ö1 kriter 3      |
| Kapasite yükü            | gereken saat ÷ kullanılabilir saat (makine × hafta)                                                                                         | R4               |
| OEE                      | Kullanılabilirlik × Performans × Kalite                                                                                                     | Ö1 §3.1          |
| Kullanılabilirlik        | çalışma süresi ÷ planlanan üretim süresi                                                                                                    | Ö1 §3.1          |
| Performans               | (ideal çevrim süresi × toplam adet) ÷ çalışma süresi                                                                                        | Ö1 §3.1          |
| Kalite                   | sağlam adet ÷ toplam adet                                                                                                                   | Ö1 §3.1          |
| Kullanım oranı           | üretim süresi ÷ planlanmış zaman (planlı duruş hariç)                                                                                       | Ö1 §3.1          |
| Hurda adet               | toplam adet − sağlam adet [Karar]                                                                                                           | —                |
| Fire oranı               | hurda adet ÷ toplam adet (dönem veya sipariş)                                                                                               | Ö1 §3.1, Kural Q |
| Stok devir hızı          | dönem tüketim değeri ÷ ((açılış + kapanış envanter değeri) ÷ 2)                                                                             | Ö1 §3.1          |
| Zamanında teslim         | termininde/önce teslim edilen ÷ dönemde teslim edilen tüm siparişler; açık kalan gecikmiş siparişler paydaya dahil, zamanında sayılmaz      | Ö1 §3.1          |

**Çözümlü örnekler (mock veri ve test, Ö2 §6.2):**

- ROP, ITM001: d = 7,71 birim/gün, σd = 1,57, L = 7 gün, z = 1,65 → **60,82**
- Yük, M3, 4. hafta: 84,81 ÷ 80 = **%106,0** → Aşırı Yük (kritik)
- OEE, M1: planlı 18.180 dk, çalışma 15.337,8 dk, ideal çevrim 1,393 dk/adet, toplam 9.670, sağlam 9.436 → Kullanılabilirlik %84,4 · Performans %87,8 · Kalite %97,6 · **OEE %72,3**
- Zamanında teslim: 89 ÷ 110 = **%80,9**
- Test toleransları: yük ±1 yp; %-KPI ±0,5 yp; stok devir hızı ±0,01 kez; ROP 0,01 birim.

### 4.2 Uyarı ve kritik eşikleri [Karar]

| Tür           | Uyarı (`uyari`)  | Kritik (`kritik`) | Sonuç                                                                                        |
| ------------- | ---------------- | ----------------- | -------------------------------------------------------------------------------------------- |
| Düşük stok    | 0 < bakiye ≤ ROP | bakiye = 0        | Eşik geçişi başına tek uyarı; bakiye ROP üstüne çıkmadan yeni uyarı yok (R3); kayıttan ≤ 5 s |
| Kapasite      | %85 ≤ yük ≤ %100 | yük > %100        | Kritikte sipariş KARAR_BEKLIYOR olur; uyarı düzeyi onayı engellemez (Kural C)                |
| Kalite (fire) | fire > %5        | fire > %10        | Panoda kalite işareti, yönetici inceler; sipariş durumu değişmez (Kural Q)                   |

Diğer eşikler: ekran yükleme ≤ 3 s (R6) · CSV 1.000 satır ≤ 30 s (R11) · saha formları ≤ 6 alan.

### 4.3 Doğrulama (Kural V, R8)

- Ürün/kalem ve makine tanımlı, miktar > 0, termin geçmişte değil, işlem/üretim tarihi gelecekte değil, zorunlu alanlar dolu, sağlam ≤ toplam.
- Hata mesajı alan altında açıkça gösterilir; hiçbir şey kaydedilmez.

### 4.4 Badge'ler: renk / simge / anlam [Karar]

**Ortak badge sınıfı:** `inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset` + inline SVG simge (`h-3.5 w-3.5`, `aria-hidden="true"`) + metin. Simge ve metin **zorunludur**.

| Renk        | Tailwind sınıfları (açık · koyu)                                                                                           | Simge                                    | Kullanım                                                                     |
| ----------- | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------- |
| **emerald** | `bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30` | onay işareti (✓)                         | ONAYLANDI · TESLİM EDİLDİ · Normal                                           |
| **amber**   | `bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/30`             | uyarı üçgeni (⚠) / saat (Karar Bekliyor) | Karar Bekliyor · Yük Uyarısı (%85–100) · Düşük Stok (uyarı) · Kalite İşareti |
| **rose**    | `bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-400 dark:ring-rose-500/30`                   | çarpı daire (✕) / ünlem daire (!)        | İPTAL · Aşırı Yük (> %100) · Kritik Uyarı · Malzeme Yetersiz                 |
| **sky**     | `bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-400 dark:ring-sky-500/30`                         | bilgi (i) / ilerleme oku                 | ÜRETİME VERİLDİ · ÜRETİMDE · STOKTA · Bilgi                                  |
| **slate**   | `bg-slate-100 text-slate-700 ring-slate-500/20 dark:bg-slate-500/10 dark:text-slate-300 dark:ring-slate-500/30`            | duraklat (‖) / eksi (—) / göz            | BEKLEMEDE · Hesaplanamaz · Görüldü                                           |

- Isı haritası hücreleri aynı paletin dolgu tonlarını kullanır (Normal emerald, Yük Uyarısı amber, Aşırı Yük rose) ve hücrede **% değeri + simge** bulunur.
- Palet gri tonlamada kontrol edilir; renk tek bilgi taşıyıcısı değildir (R13).

**Sipariş durumları:**

| Kod               | Etiket          | Renk    | Anlam                                                                    |
| ----------------- | --------------- | ------- | ------------------------------------------------------------------------ |
| `KARAR_BEKLIYOR`  | Karar Bekliyor  | amber   | M veya C başarısız; yönetici kararı bekleniyor [Karar]                   |
| `ONAYLANDI`       | Onaylandı       | emerald | V, M, C geçti (otomatik) veya yönetici onayladı/taşıdı                   |
| `BEKLEMEDE`       | Beklemede       | slate   | Yönetici bekletti; stok/kapasite değişince M ve C yeniden kontrol edilir |
| `IPTAL`           | İptal           | rose    | Yönetici reddetti                                                        |
| `URETIME_VERILDI` | Üretime Verildi | sky     | Malzeme stoktan çıkıldı                                                  |
| `URETIMDE`        | Üretimde        | sky     | Üretim kaydı giriliyor                                                   |
| `STOKTA`          | Stokta          | sky     | Sağlam adet mamul stoğuna girdi                                          |
| `TESLIM_EDILDI`   | Teslim Edildi   | emerald | Teslim tarihi kaydedildi; OTD'yi besler                                  |

### 4.5 Sipariş durum geçişleri ve onay akışı (R10)

| Önceki          | Tetikleyici                                         | Yeni                                           | Kim                       |
| --------------- | --------------------------------------------------- | ---------------------------------------------- | ------------------------- |
| —               | Sipariş girişi; V başarısız                         | (kaydedilmez)                                  | Sistem                    |
| —               | Sipariş girişi; V, M, C geçti                       | ONAYLANDI                                      | Sistem (planlamacı adına) |
| —               | Sipariş girişi; M veya C başarısız                  | KARAR_BEKLIYOR                                 | Sistem                    |
| KARAR_BEKLIYOR  | Onayla / Başka hafta veya makineye taşı (+ gerekçe) | ONAYLANDI                                      | Yönetici                  |
| KARAR_BEKLIYOR  | Beklet (+ gerekçe)                                  | BEKLEMEDE                                      | Yönetici                  |
| KARAR_BEKLIYOR  | Reddet (+ gerekçe)                                  | İPTAL                                          | Yönetici                  |
| BEKLEMEDE       | Stok/kapasite değişti, M ve C tekrar sağlandı       | **KARAR_BEKLIYOR** (otomatik onay yok) [Karar] | Sistem                    |
| ONAYLANDI       | Üretime Ver                                         | ÜRETİME VERİLDİ                                | Planlamacı / Yönetici     |
| ÜRETİME VERİLDİ | İlk üretim kaydı                                    | ÜRETİMDE                                       | Vardiya Amiri             |
| ÜRETİMDE        | Mamul girişi (yalnızca sağlam adet)                 | STOKTA                                         | Depo Sorumlusu            |
| STOKTA          | Teslim (teslim tarihi)                              | TESLİM EDİLDİ                                  | Depo Sorumlusu            |

- Kalite (Q) durum değiştirmez; **Kalite İşareti** ekler.
- Her geçiş kullanıcı + zaman (+ gerekçe) ile kaydedilir; tabloda olmayan geçiş UI'da sunulmaz ve sunucuda reddedilir.
- Her kayıttan sonra sunucu yeniden hesaplar: stok bakiyeleri, yeniden sipariş uyarıları, makine yükü, KPI'lar; ön yüz ilgili sorguları yeniler.

### 4.6 Veri bütünlüğü

- Stok defteri **yalnızca ekleme**; düzeltme ters kayıtla; silme yok (H1, H12).
- Kayıt + bakiye güncellemesi + uyarı kontrolü tek veritabanı işleminde (I2).
- Eşzamanlı yazma çakışmasında anlaşılır mesaj ve verinin yeniden yüklenmesi (R16).
- Girdi doğrulama ve çıktı kaçışlama; React'te `dangerouslySetInnerHTML` kullanılmaz (H11).

---

## 5. Örnek Veri Şemaları (TypeScript)

> Alan adları I1 örneğindeki (`itemCode`, `qty`, `kind`, `date`) üslupla İngilizcedir; UI etiketleri Türkçedir. Tarihler API'de ISO 8601, UI'da gg.aa.yyyy. `// API` = biçimi API sözleşmesinde kesinleşecek alan (Bölüm 6).

```ts
// ---- Roller ----
export type Role =
  | "planlamaci"
  | "yonetici"
  | "depo_sorumlusu"
  | "vardiya_amiri";

export const ROLE_LABELS: Record<Role, string> = {
  planlamaci: "Planlamacı",
  yonetici: "Yönetici",
  depo_sorumlusu: "Depo Sorumlusu",
  vardiya_amiri: "Vardiya Amiri",
};

export interface User {
  id: string;
  username: string;
  role: Role;
  createdAt: string;
  // parola istemciye hiç gelmez; sunucuda tuzlanmış özet (R17)
}

export interface LoginRequest {
  username: string;
  password: string;
}

// ---- Ana veri ----
export interface Item {
  itemCode: string; // "ITM001"
  name: string;
  unit: string; // API: birim listesi
  openingBalance: number;
  avgDailyDemand: number; // d, birim/gün
  demandStdDev: number; // σd
  leadTimeDays: number; // L, gün
  serviceLevel: number; // 0.95 → z = 1.65
  rop: number; // sunucuda hesaplanır, salt-okunur
}

export interface BomLine {
  // tek seviyeli ürün ağacı (Kural M)
  productCode: string;
  materialCode: string;
  qtyPerUnit: number;
}

export interface Machine {
  machineCode: string; // "M1"
  name: string;
  idealCycleTimeMin: number; // dk/adet
  processTimeHoursPerUnit: number; // saat/adet (API: ürün bazlı olabilir)
}

export interface ShiftCalendar {
  machineCode: string;
  week: number; // API: hafta biçimi
  plannedHours: number;
  plannedDowntimeHours: number;
}

// ---- Stok ----
export type StockTxKind =
  | "giris"
  | "cikis"
  | "mamul_girisi"
  | "teslim"
  | "ters_kayit"; // API: kesin liste

export interface StockTxRequest {
  // POST /api/stock-tx
  itemCode: string;
  qty: number; // > 0
  kind: StockTxKind;
  date: string;
  orderId?: string; // mamul girişi / teslim
  deliveredAt?: string; // teslim
}

export interface StockTx extends StockTxRequest {
  id: string;
  reversesTxId?: string; // ters kayıt bağlantısı
  createdBy: string;
  createdAt: string;
}

export interface StockTxResponse {
  newBalance: number;
  alert: Alert | null;
}

export type StockStatus = "normal" | "dusuk_stok" | "kritik";

export interface StockBalance {
  itemCode: string;
  name: string;
  unit: string;
  balance: number;
  rop: number;
  status: StockStatus; // kritik: balance = 0; dusuk_stok: 0 < balance ≤ rop
  suggestedOrderQty?: number; // EOQ (R15)
  lastTxBy?: string;
  lastTxAt?: string;
}

// ---- Sipariş ----
export type OrderStatus =
  | "KARAR_BEKLIYOR"
  | "ONAYLANDI"
  | "BEKLEMEDE"
  | "IPTAL"
  | "URETIME_VERILDI"
  | "URETIMDE"
  | "STOKTA"
  | "TESLIM_EDILDI";

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  KARAR_BEKLIYOR: "Karar Bekliyor",
  ONAYLANDI: "Onaylandı",
  BEKLEMEDE: "Beklemede",
  IPTAL: "İptal",
  URETIME_VERILDI: "Üretime Verildi",
  URETIMDE: "Üretimde",
  STOKTA: "Stokta",
  TESLIM_EDILDI: "Teslim Edildi",
};

export interface OrderRequest {
  productCode: string;
  qty: number;
  dueDate: string; // termin
  machineCode: string;
  week: number;
}

export interface Order extends OrderRequest {
  id: string; // API: sipariş no biçimi
  status: OrderStatus;
  flags: {
    materialShort: boolean; // Malzeme Yetersiz
    capacityWarning: boolean; // %85–100
    overload: boolean; // > %100
    qualityFlag: boolean; // fire > %5
  };
  deliveredAt?: string;
}

export interface OrderTransition {
  orderId: string;
  from: OrderStatus | null;
  to: OrderStatus;
  byUser: string;
  at: string;
  reason?: string;
}

export type ManagerDecision = "onayla" | "tasi" | "beklet" | "reddet";

export interface ManagerDecisionRequest {
  orderId: string;
  decision: ManagerDecision;
  reason: string; // zorunlu
  newWeek?: number; // tasi
  newMachineCode?: string; // tasi
}

// ---- Üretim ----
export interface ProductionRecordRequest {
  machineCode: string;
  date: string;
  runTimeMin: number;
  totalUnits: number; // tam sayı
  goodUnits: number; // ≤ totalUnits
  downtimeMin?: number;
  orderId?: string; // opsiyonel (Q kuralı)
}

export interface ProductionRecord extends ProductionRecordRequest {
  id: string;
  scrapUnits: number; // = totalUnits − goodUnits (otomatik)
  scrapRatePct: number;
  createdBy: string;
  createdAt: string;
  // operatör kimliği yok (H8)
}

// ---- Kapasite ----
export type CapacityStatus = "normal" | "yuk_uyarisi" | "asiri_yuk";

export interface CapacityCell {
  machineCode: string;
  week: number;
  plannedHours: number;
  plannedDowntimeHours: number;
  availableHours: number;
  requiredHours: number;
  loadPct: number;
  status: CapacityStatus; // yuk_uyarisi: 85–100; asiri_yuk: > 100
}

// ---- KPI ----
export type KpiValue = number | "hesaplanamaz";

export interface KpiCard {
  key:
    | "oee"
    | "kullanim_orani"
    | "fire_orani"
    | "stok_devir_hizi"
    | "zamaninda_teslim";
  label: string;
  value: KpiValue;
  unit: "%" | "kez";
  formula: string;
  period: { from: string; to: string };
  lastUpdated: string;
  components?: {
    availability: KpiValue;
    performance: KpiValue;
    quality: KpiValue;
  }; // OEE
}

export interface MachineKpiRow {
  machineCode: string;
  plannedMin: number;
  runTimeMin: number;
  idealCycleTimeMin: number;
  totalUnits: number;
  goodUnits: number;
  availabilityPct: KpiValue;
  performancePct: KpiValue;
  qualityPct: KpiValue;
  oeePct: KpiValue;
  utilizationPct: KpiValue;
}

// ---- Uyarı ----
export type AlertType = "dusuk_stok" | "kapasite" | "kalite";
export type AlertLevel = "uyari" | "kritik";

export interface Alert {
  id: string;
  type: AlertType;
  level: AlertLevel;
  itemCode?: string;
  machineCode?: string;
  week?: number;
  orderId?: string;
  message: string;
  createdAt: string;
  seen: boolean;
  seenBy?: string;
  seenAt?: string;
}

// ---- Pano ----
export interface DashboardResponse {
  // GET /api/dashboard?from=&to=
  stock?: { belowRop: StockBalance[]; activeAlertCount: number }; // planlamaci, yonetici, depo
  capacity?: { cells: CapacityCell[]; peakMachineCode: string }; // planlamaci, yonetici, vardiya
  kpis?: KpiCard[]; // planlamaci, yonetici
  qualityFlaggedOrders?: Order[];
  dataAsOf: string;
}

// ---- Parametreler ----
export interface ThresholdParams {
  capacityWarnPct: number; // 85
  capacityCriticalPct: number; // 100
  scrapWarnPct: number; // 5
  scrapCriticalPct: number; // 10
  defaultServiceLevel: number; // 0.95
}

// ---- CSV ----
export interface ImportPreview {
  totalRows: number;
  validRows: number;
  errors: { row: number; field?: string; message: string }[];
}

export interface ImportResult {
  importId: string; // geri alma için
  acceptedRows: number;
  errors: { row: number; field?: string; message: string }[];
}

// ---- Denetim ----
export interface AuditEntry {
  id: string;
  user: string;
  action: "ekleme" | "guncelleme";
  entity: string;
  entityId: string;
  at: string;
}

// ---- Hata yanıtı ----
export interface ApiError {
  // API: kesin biçim
  message: string; // kullanıcıya gösterilecek Türkçe mesaj (R8)
  fieldErrors?: Record<string, string>;
}
```

---

## 6. Backend / API Sözleşmesinde Netleşecek Açık Noktalar

> Ön yüz bu noktalar netleşene kadar mock veriyle ve Bölüm 5'teki varsayılan tiplerle ilerler. I1 tanımı Ö2'ye göre arka uçla birlikte sabitlenecektir.

1. **Uç nokta listesi ve yanıt şemaları:** Raporda yalnızca `/api/stock-tx`, `/api/orders`, `/api/dashboard`, `/api/alerts`, `/api/import`, `/api/export` adları ve iki örnek var. Kimlik doğrulama, stok bakiyeleri, işlem defteri, üretim kayıtları, KPI, ana veri, eşik parametreleri, kullanıcılar ve denetim kaydı uç noktaları tanımlanmalı.
2. **Kimlik doğrulama mekanizması:** Oturum çerezi mi, token mı; oturum süresi; süre dolunca yanıt kodu.
3. **Hata yanıt biçimi:** `ApiError` yapısı, HTTP kodları; doğrulama (400), yetki (401/403), eşzamanlı yazma çakışması (409) ayrımı ve mesaj metinleri.
4. **Bakiye önizlemesi:** "Kaydetmeden önce yeni bakiye" için sunucu tarafında bir ön hesap (dry-run) uç noktası mı olacak, yoksa mevcut bakiye + miktar gösterimi mi yeterli.
5. **Stok işlem türleri:** `kind` için kesin değer listesi; üretime vermedeki malzeme çıkışının ayrı bir tür olarak defterde görünüp görünmeyeceği; ters kaydın orijinal kayda bağlanma biçimi (`reversesTxId`).
6. **CSV şablonları:** Hangi varlıkların içe aktarılacağı (kalem, makine, vardiya takvimi, sipariş, stok işlemi, üretim kaydı), her biri için sabit sütun listesi, dosya boyut sınırı ve geri alma (`importId`) davranışı. Sütun tanımı Okan'dan gelecek (Ö2 I3).
7. **Kalem ek alanları:** Birim listesi; kalem tipi (malzeme / mamul) alanı; stok devir hızı için **birim değer/maliyet** alanı; EOQ girdileri (D, S, H) ve nereden girileceği.
8. **İşlem süreleri:** İdeal çevrim süresi ve planlanmış işlem süresinin makineye mi, ürün-makine çiftine mi bağlı olduğu.
9. **Duruş:** Üretim kaydındaki duruşun planlı/plansız ayrımı ve Kullanılabilirlik hesabına etkisi.
10. **Biçimler:** Sipariş No biçimi; hafta biçimi (ISO hafta numarası mı, dönem içi sıra mı).
11. **Düzenleme / silme uç noktaları:** Ana veri silme (kullanımdaki kalem/makine), üretim kaydı düzeltme ve sipariş düzenleme/silme kuralları (matriste ➖ olan hücreler).
12. **Mükerrer giriş uyarısı (Ö2 H1):** Sunucunun hangi koşulda (aynı kalem, miktar, tarih, kısa süre) uyarı döndüreceği ve yanıt biçimi.
13. **KPI hedefleri:** Panoda "hangi KPI sapıyor" sorusu için fire oranı dışındaki KPI'lara hedef değer sunucudan gelecek mi; gelmezse yalnızca değer + eşiksiz gösterim yapılır.
14. **Pano yanıtının rol bazlı süzülmesi:** `DashboardResponse` alanlarının sunucuda rol bazlı mı döndürüleceği, yoksa ön yüzün mü gizleyeceği (güvenlik için sunucu tarafı önerilir, R9).
15. **Stok ve sipariş ekranlarının üst KPI kartları:** Kart verilerinin (ör. durum bazında sipariş sayıları, ROP altındaki kalem sayısı) ayrı uçtan mı yoksa liste yanıtından mı türetileceği.

### Kapsam önceliği (kesme sırası, Ö2 §1)

Zaman daralırsa önce **Olabilir**: R19 (görüldü işareti), R15 (EOQ), R14 (denetim kaydı); sonra **Olmalı**: R12 (CSV dışa aktarma), R11 (CSV içe aktarma).
