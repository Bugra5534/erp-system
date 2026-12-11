# Team 32 ERP-lite — Veritabanı (IE veri modeli)

**Hazırlayan:** Okan Sırma (IE) · **Kullanan:** Buğra Karkucak (back-end) · **Hedef:** SQL Server 2025 Express

Bu paket, Assignment 2'deki IE görevlerinin veritabanı karşılığıdır:
- **Veri modeli:** tablolar, anahtarlar ve kısıtlar
- **Proses kuralları:** sipariş durumları, izin verilen geçişler ve eşik parametreleri
- **Hesap formülleri:** stok bakiyesi, ROP, EOQ, kapasite yükü, darboğaz ve 5 KPI
- **Sentetik test verisi ve bağımsız referans hesap tablosu (F12)**

Bütün hesaplar veritabanında **view** ve **fonksiyon** olarak hazır. Back-end bu view'lardan okur, front-end yalnızca gelen sayıyı gösterir. Böylece her KPI tek bir yerde hesaplanmış olur (A2 §8.2, R5).

---

## 1. Dosyalar ve çalıştırma sırası

Boş bir veritabanında SSMS ya da `sqlcmd` ile sırayla çalıştırın:

| Sıra | Dosya | İçerik |
|---|---|---|
| 1 | `sql/01_schema.sql` | 21 tablo, anahtarlar, CHECK kısıtları, indeksler |
| 2 | `sql/02_reference_data.sql` | Roller, parametreler, z tablosu, sipariş durumları, izin verilen geçişler, stok hareket türleri |
| 3 | `sql/03_views.sql` | Bütün hesap view'ları (stok, ROP/EOQ, yük, OEE, devir hızı, OTD) |
| 4 | `sql/04_functions_procedures.sql` | Dönem fonksiyonları, kural kontrolü, stok hareketi ve durum değiştirme prosedürleri |
| 5 | `sql/05_seed_data.sql` | Sentetik test verisi (sadece test/demo veritabanı için) |
| 6 | `sql/06_rebuild_balances_alerts.sql` | Toplu yüklemeden sonra bakiyeleri ve açık uyarıları yeniden kurar |

```
sqlcmd -S .\SQLEXPRESS -d ERPLite -i sql\01_schema.sql
... (02 → 06 aynı şekilde)
```

> Not: Hesap mantığı SQLite üzerinde otomatik testle doğrulandı (27/27 kontrol geçti, `reference/test_results.txt`). SQL Server'ın kendisinde henüz çalıştırılmadı. İlk çalıştırmada T-SQL sözdizimi hatası çıkarsa hatayı Okan'a iletin.

---

## 2. Tablolar

```mermaid
erDiagram
    item ||--o{ stock_transaction : "ledger"
    item ||--|| item_stock : "balance"
    item ||--o{ reorder_alert : ""
    item ||--o{ bom : "product / material"
    item ||--o{ routing : "product"
    machine ||--o{ routing : ""
    machine ||--o{ machine_week_capacity : ""
    planning_week ||--o{ machine_week_capacity : ""
    planning_week ||--o{ calendar_day : ""
    routing ||--o{ production_order : ""
    production_order ||--o{ order_status_history : ""
    production_order ||--o{ production_log : ""
    production_order ||--o{ stock_transaction : "release / FG / delivery"
    app_user ||--o{ production_order : "created_by"
    app_role ||--o{ app_user : ""
```

| Grup | Tablo | Ne tutar |
|---|---|---|
| Kullanıcı | `app_role`, `app_user` | 4 rol (MANAGER, PLANNER, CLERK, SUPERVISOR). Şifre yalnızca salt'lı hash olarak saklanır (R17); hash'i back-end üretir. |
| Parametre | `app_parameter`, `service_level_z` | Kapasite uyarı eşiği %85, kapasite sınırı %100, fire sınırı %5, ROP için 28 günlük talep penceresi, yılda 365 gün. Hizmet düzeyinden z değeri: %95 → 1,65. Bu değerleri müdür değiştirebilir. |
| Takvim | `planning_week`, `calendar_day` | Planlama haftaları ve günler. `day_index` ROP penceresi için kullanılır. |
| Ana veri | `item`, `machine`, `routing`, `bom`, `machine_week_capacity` | Malzeme ve ürünler, makineler, ürün–makine süreleri (standart süre, ideal çevrim süresi, setup), tek seviyeli ürün ağacı, makine-hafta vardiya saati ve planlı duruş |
| Sipariş | `order_status`, `order_status_transition`, `production_order`, `order_status_history` | Proses haritasındaki durumlar, izin verilen geçişler (R10) ve her geçişin kim tarafından, ne zaman, hangi gerekçeyle yapıldığı |
| Stok | `stock_tx_kind`, `stock_transaction`, `item_stock` | Sadece ekleme yapılan hareket defteri (ledger) ve güncel bakiye. Kayıt silinmez; düzeltme ters kayıtla (REV_IN / REV_OUT) yapılır. |
| Uyarı | `reorder_alert` | Yeniden sipariş uyarıları. Her ürün için en fazla bir açık uyarı olabilir (filtreli unique index, R3). "Görüldü" bilgisi de burada tutulur (R19). |
| Üretim | `production_log` | Sipariş, makine, gün ve vardiya bazında çalışma süresi, setup, plansız duruş, toplam ve sağlam adet. Operatör kimliği tutulmaz (H8). |
| Denetim | `audit_log` | Kim neyi ne zaman değiştirdi (R14) |

**Stok hareket türleri:** `OPEN` (açılış), `RECEIPT` (tedarikçiden giriş), `ISSUE` (üretime çıkış), `FG_RECEIPT` (mamul giriş), `DELIVERY` (sevkiyat), `ADJ_IN/ADJ_OUT` (sayım düzeltmesi), `REV_IN/REV_OUT` (ters kayıt). Miktar her zaman pozitif girilir; işaret `stock_tx_kind.direction` sütunundan gelir.

---

## 3. Back-end için: hangi ekran hangi view'dan okur

| Ekran / API | Kaynak | Önemli sütunlar |
|---|---|---|
| Stok paneli | `v_stock_status` | balance, rop, eoq, below_rop, alert_state (NEW / SEEN) |
| Uyarı listesi | `v_open_alerts` | item_code, raised_at, suggested_qty (EOQ), alert_state |
| Kapasite ısı haritası | `v_machine_week_load` | load_pct, load_flag (OK / WARNING / OVERLOAD), is_most_loaded_in_week |
| Dönem yükü ve darboğaz | `fn_load_period(@hafta_bas, @hafta_bit)` | load_pct, is_bottleneck |
| Makine KPI'ları (haftalık) | `v_kpi_machine_week` | availability, performance, quality, oee, utilisation, scrap_ratio, oee_status |
| Makine ve tesis KPI'ları (dönem) | `fn_kpi_period_machine(@bas, @bit)` | Aynı sütunlar; `machine_code = 'PLANT'` satırı tesis toplamıdır |
| Envanter devir hızı ve OTD | `fn_kpi_period_plant(@bas, @bit)` | inventory_turnover, on_time_delivery, orders_due, orders_on_time |
| Sipariş kalite bayrağı (Kural Q) | `v_order_quality` | scrap_ratio, quality_flag |
| Stok doğrulama (R1 testi) | `v_item_balance` | Her üründe mismatch_flag = 0 olmalı |

**Örnek: dashboard KPI'ları (1.–4. hafta)**
```sql
SELECT * FROM fn_kpi_period_machine(1, 4);   -- M1..M5 + PLANT
SELECT * FROM fn_kpi_period_plant(1, 4);     -- devir hızı + OTD
SELECT * FROM fn_load_period(1, 4) ORDER BY load_pct DESC;
```

Oranlar **kesir** olarak döner (0,5365 = %53,65). Ekranda yüzdeye çevirmek front-end'in işidir. Hesaplanamayan bir değer `NULL` döner ve ilgili `_status` sütununda `NOT_COMPUTABLE` yazar. Bu durumda ekranda **"not computable"** gösterilmeli, 0 gösterilmemeli (R18).

---

## 4. Back-end kuralları (bunlara uyulmazsa testler bozulur)

1. **Her stok hareketi `sp_post_stock_transaction` ile kaydedilmeli.** Prosedür tek bir veritabanı transaction'ında üç iş yapar:
   - Hareketi defterine ekler.
   - Bakiyeyi `balance = balance + miktar` şeklinde günceller. Değer önce okunup sonra yazılmaz; böylece aynı anda iki kayıt gelse bile güncelleme kaybolmaz (R16).
   - ROP kontrolü yapar ve uyarıyı açar ya da kapatır (R3).

   Stokta olandan fazla çıkış reddedilir (R8). `item_stock` tablosuna doğrudan yazılmamalı.
   ```sql
   DECLARE @bal DECIMAL(14,2), @alert BIT, @tx INT;
   EXEC sp_post_stock_transaction @item_id = 5, @tx_kind = 'ISSUE', @quantity = 120,
        @tx_date = '2026-11-30', @user_id = 3, @order_id = 42,
        @new_balance = @bal OUTPUT, @alert_raised = @alert OUTPUT, @new_tx_id = @tx OUTPUT;
   ```
2. **Sipariş durumu yalnızca `sp_change_order_status` ile değiştirilmeli.**
   - Prosedür geçişi `order_status_transition` tablosuyla ve kullanıcının rolüyle karşılaştırır. İzin verilmeyen geçişi reddeder (R10).
   - Müdür kararlarında gerekçe zorunlu.
   - `DELIVERED` durumuna geçerken teslim tarihi zorunlu.
   - Otomatik adımlarda (kural kontrolü, ilk üretim kaydı) `@is_system = 1` gönderilmeli.
3. **Yeni sipariş kaydı:**
   - Önce back-end Kural V'yi kontrol eder: ürün ve makine tanımlı mı, miktar > 0 mı, termin geçmişte değil mi, zorunlu alanlar dolu mu.
   - Sonra `SELECT * FROM fn_check_order_rules(@urun, @makine, @hafta, @miktar)` çalıştırılır. Bu fonksiyon `rule_m_ok` (malzeme yeterli mi), `load_after_pct` (bu siparişle birlikte yük) ve `rule_c_flag` (OK / WARNING / OVERLOAD) değerlerini döner.
   - `rule_m_ok = 1` ve flag OVERLOAD değilse sipariş `APPROVED` olarak kaydedilir. Aksi halde `PENDING_DECISION` olur ve müdür kararı bekler.
   - Siparişin eklenmesi ve `order_status_history` tablosuna ilk satırın (from_status = NULL) yazılması aynı transaction içinde yapılmalı.
4. **Serbest bırakma (release):** Önce sipariş `RELEASED` durumuna geçirilir. Sonra ürün ağacındaki her malzeme için `ISSUE` hareketi `sp_post_stock_transaction` ile kaydedilir.
5. **Toplu yükleme (CSV import veya seed) sonrası** `06_rebuild_balances_alerts.sql` bir kez çalıştırılmalı.
6. **Sorgular parametreli olmalı** (SQL injection, H11). Kullanıcıdan gelen değerler sorgu metnine string olarak eklenmemeli.

---

## 5. IE kararları (KPI tanım sayfasına ek)

- **ROP:** Pencere bugüne kadar son 28 takvim günü (veri bugünden önce bitiyorsa son takvim günü). Tüketim olmayan günler 0 sayılır. σd örneklem standart sapmasıdır (n−1). Talep, `ISSUE` ve `DELIVERY` hareketleridir; ters kayıt tüketimi düşer.
- **EOQ:** `√(2DS/H)`, burada D = d̄ × 365, S = `order_cost`, H = `unit_cost × holding_cost_rate`. Uyarıdaki önerilen miktar EOQ'nun yukarı yuvarlanmış halidir.
- **Yeniden sipariş uyarısı:** Yalnızca `is_reorder_controlled = 1` olan ürünlerde açılır. Bu veride hammaddeler 1, mamuller 0 (siparişe göre üretim). Mamullerin ROP değeri yine de hesaplanıp gösterilir.
- **Kapasite yükü:** Gerekli saat = (miktar × standart süre + setup) / 60. Yüke `counts_for_load = 1` olan durumlar sayılır: APPROVED, RELEASED, IN_PRODUCTION, IN_STOCK, DELIVERED.
- **OEE ve kullanım oranı:**
  - Planlı üretim süresi = vardiya saati − planlı duruş.
  - Kullanım oranı = (çalışma + setup) / planlı süre. Availability ise sadece çalışma / planlı süre.
  - Planlı süre 0 ise KPI hesaplanamaz.
  - Çalışma süresi 0 ise OEE = 0 alınır, P ve Q hesaplanamaz.
  - İdeal çevrim süresi eksik bir kayıt varsa P ve OEE hesaplanamaz.
- **Dönem KPI'ları:** Önce pay ve paydalar toplanır, bölme bir kez yapılır. 4 haftalık OEE, haftalık OEE'lerin ortalaması değildir.
- **Envanter devir hızı:** Yalnızca hammaddeler, standart maliyetle değerlenir.
- **OTD:** İptal edilen siparişler paydaya girmez. Termini geçmiş ama teslim edilmemiş siparişler paydada kalır ve zamanında sayılmaz.

---

## 6. Test verisi ve referans sonuçlar

Test verisi `tools/generate_seed.py` (seed 32) ile üretildi:
- 30 ürün (20 hammadde, 10 mamul) ve 5 makine
- 4 hafta (2–29 Kasım 2026), 2 vardiya × 8 saat × 5 gün, 0–6 saat planlı duruş
- 110 sipariş, 279 üretim kaydı (100 makine-gün), 570 stok hareketi

Bağımsız Python referans hesapları `reference/reference_calculations.xlsx` dosyasında. View sonuçları bu dosyayla karşılaştırıldı:

| Kontrol | Sonuç |
|---|---|
| R1 bakiye = defter (30 ürün) | 0 fark |
| R2 ROP / R15 EOQ | Fark < 1e-9 |
| R4 yük, 20 makine-hafta | M3-W4 %105,9 **OVERLOAD**, M3-W2 %91,9 WARNING; 4 haftalık darboğaz M3 (%81,6) |
| R5 tesis KPI'ları (1–4. hafta) | OEE %53,7 (A %60,9 · P %90,8 · Q %97,2), kullanım %64,3, fire %2,8, devir hızı 1,41, OTD %73,6 (64/87) |
| Kural Q | PO-0026 (fire > %5) |
| R3 uyarı | Açık uyarı RM007; senaryo testi: düşünce 1 kez açılır, toparlanınca kapanır, yeniden düşünce tekrar açılır |
| R10 | 481 durum geçmişi satırının hepsi izin verilen geçiş |

Testi tekrar çalıştırmak için: `python3 tools/generate_seed.py && python3 tools/test_in_sqlite.py`

> A2 §6.2'deki örnek sayılar (ITM001 ROP 60,81; M3 4. hafta %106,0; M1 OEE %72,3; OTD %80,9) önceki prototip verisinden geliyor. Final raporda bu veri setinin sayıları kullanılmalı.

---

## 7. CSV import sütunları (I3, R11)

UTF-8, başlık satırı var, ayraç `;` veya `,`, tarih formatı `gg.aa.yyyy`.

| Dosya | Sütunlar |
|---|---|
| Stok hareketi | `item_code; tx_kind; quantity; tx_date; order_no (boş olabilir); note` |
| Üretim kaydı | `order_no; machine_code; log_date; shift_no; run_minutes; setup_minutes; unplanned_downtime_minutes; total_units; good_units` |
| Ürün ana verisi | `item_code; item_name; item_type; unit; unit_cost; lead_time_days; service_level; order_cost; holding_cost_rate; is_reorder_controlled` |

Hatalı satır satır numarasıyla raporlanır, geri kalan satırlar yüklenir. Stok hareketleri import edildikten sonra `06_rebuild_balances_alerts.sql` çalıştırılmalı ya da her satır `sp_post_stock_transaction` ile kaydedilmeli.
