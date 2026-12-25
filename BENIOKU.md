# Yavuztürk Underground

Cuma gecesi 00.00–01.00 maçının kadrosunu toplar ve oyuncu puanları ile mevkileri kullanarak denk iki takım kurar. İlk 14 kişi asıl, sonrakiler geliş sırasına göre yedektir. Kadrodan biri çıkınca sıradaki yedek girer.

Oyuncular adını seçip yöneticinin belirlediği dört rakamlı PIN ile girer. PIN'i belirlenmemiş hesaplara giriş yapılamaz; ilk girişte hesap sahiplenme kapalıdır. Oyuncu kendi katılımını ve mevkisini değiştirebilir, diğer oyunculara 1–10 arasında puan verebilir. Oturumlar yedi gün geçerlidir. PIN değişince oyuncunun eski oturumları kapanır. Puanlar ekranında giriş yapan oyuncular kimin kime kaç puan verdiğini görebilir; ortalamalar ilk oydan itibaren görünür ve takım dengesinde kullanılır. Tek oy varsa ortalama verilen puanın kendisidir. Yönetici oyuncuları ve PIN'lerini yönetir. Takımlar başlangıçta otomatik hesaplanır. Yönetici takımları elle kaydederse o maç için takım üyeleri kilitlenir; puan ve mevki değişimleri oyuncuları diğer takıma taşımaz.

Birden fazla oyuncuya aynı PIN verilirse o PIN'i bilen kişiler birbirlerinin hesabına girebilir. Yönetici ve oyuncu hesaplarını birbirinden ayırmak için ayrı PIN'ler kullanılmalıdır. Gerçek PIN'leri kaynak kodda veya yayın paketinde tutma.

## Bilgisayarda çalıştırma

Node.js 20 veya üzeri gerekir. Bu klasörde:

```sh
npm install
npm start
```

Ardından [uygulamayı aç](http://localhost:4173). `ayar.js` içindeki bağlantı bilgileri dolu olduğunda uygulama Supabase'deki canlı verileri kullanır. Önizleme adresi yalnızca bu bilgisayardan erişilebilir; ortak kullanım için site dosyaları ayrıca yayınlanmalıdır.

İnternetten bağımsız yerel deneme için `npm run local` veya `node deneme/sunucu.mjs --yerel` kullan. Yeni yerel denemede tüm oyuncuların örnek PIN'i **1234**, yönetici **mert** hesabıdır. Bu modda PIN, puan, mevki ve katılım bilgileri `.veri/` klasöründe tutulur; sunucu yeniden açılınca korunur. Yerel veriler Supabase'e aktarılmaz. Sunucuyu `Ctrl+C` ile kapat. Yerel yedek almak için sunucu kapalıyken `.veri/` klasörünü kopyala.

Bu bilgisayarda `npm` komutu bulunmuyorsa bağımlılıklar zaten kurulu olduğundan doğrudan çalıştırılabilir:

```sh
node deneme/sunucu.mjs
```

Örnek puan ve mevkilerle ayrı, geçici bir deneme:

```sh
node deneme/sunucu.mjs --ornek
```

Örnek mod `.veri/` klasörünü kullanmaz; değişiklikleri kapanınca silinir ve sayfanın üstünde örnek veri bildirimi görünür. İki sunucuyu aynı anda çalıştırmak için ikinci komutun önüne `PORT=4174` eklenebilir.

Testler:

```sh
node --test deneme/
```

## Arkadaşlarınla ortak kullanma

Ortak veri için Supabase bağlantısı ve statik bir web yayını gerekir. Supabase bağlantı bilgileri `ayar.js` dosyasındadır. Başka bir projeye kurmak için:

1. Supabase projesinin SQL düzenleyicisinde `kurulum.sql` dosyasının tamamını çalıştır. Yeniden çalıştırmak oyuncuları ve puanları silmez.
2. Aynı düzenleyicide `select public.yonetici_yap('mert', 'SECTIGIN_PIN');` komutunu, `SECTIGIN_PIN` yerine kendine ait dört rakamlı bir PIN yazarak çalıştır. Yerel denemedeki PIN'i kullanmak zorunda değilsin.
   Oyuncuların PIN'lerini yönetici hesabından **Oyuncular → Düzenle → PIN belirle** ile ata. Yeni oyuncu eklerken ad ve PIN birlikte istenir.
3. `ayar.js` içindeki `ADRES` değerini proje adresi, `ANAHTAR` değerini herkese açık publishable/anon API anahtarı ile doldur. Secret/service role anahtarını kullanma. `ORNEK` değeri `false` kalır.
4. `npm run build` (veya `node scripts/yayin-hazirla.mjs`) ile üretilen `dist/` klasörünü statik sunucuya yükle.

Yerel `.veri/` klasörü kendiliğinden Supabase'e aktarılmaz. SQL kurulumu ilk 14 oyuncuyu ve o haftanın katılımını oluşturur; sonraki haftalarda oyuncular yeniden “Geliyorum” der. Maç tarihi İstanbul saatine göre cumartesi 01.00'de sonraki haftaya geçer.

## Dosyalar

- `uygulama.js`: maç, puanlama, oyuncular ve yönetici ekranları.
- `takim.js`: puan farkı ve mevki uygunluğuyla takım dağılımı.
- `mevkiler.js`: Dört mevki kodu ve eski ayrıntılı mevkilerin dönüşümü.
- `kurulum.sql`: tablolar, yetkiler ve uygulamanın çağırdığı fonksiyonlar.
- `deneme/`: yerel PGlite sunucusu ve otomatik testler.

## Mevkilerin etkisi

Birden fazla oyuncu aynı asıl mevkiyi seçebilir. Beş oyuncunun defans tercihi olması geçerlidir. Takım kurarken önce puan farkı en aza indirilir; en küçük farka 0,10 puan yakın adaylardan mevki uygunluğu en iyi olan seçilir. Asıl mevki öncelikli, yan mevki ikinci tercihtir.

Oyuncular yalnızca KL: Kaleci, DF: Defans, OS: Orta saha ve FV: Forvet seçer. Yedi kişilik takımların varsayılan dizilişi 2–3–1'dir: 1 kaleci, 2 defans, 3 orta saha, 1 forvet. Eksik kadrolar oyuncu sayısına göre dağıtılır. Eski ayrıntılı mevki kayıtları bu dört gruba dönüştürülür. Saha üzerinde görünen kod o maçta atanan görevidir; oyuncunun asıl tercihini değiştirmez.

## Oyuncu kartları (v0.17)

**Kartım** bölümünde herkes kendi kartını görür. Kadro, lig ve sahadaki oyuncu adına dokunarak kartı açabilirsin. Sol üstteki genel puan mevcut maç ortalamasının 10 katıdır (8,5 → 85, 10 → 100). Henüz puan verilmeyen alanlarda `—` görünür.

**Puanla → Kartı puanla** ile Hız, Şut, Pas, Dribbling, Defans ve Fizik için 1–10 arası, 0,5 adımlarla oy verilir. Altı özelliğin ortalaması en yakın 0,5 puana yuvarlanarak o maçın genel oyu olarak kaydedilir. Kart özellikleri önce her dönemde, sonra dönemler arasında eşit ağırlıkla hesaplanır ve 100 üzerinden gösterilir. Eski genel oylar korunur; geçmiş özellikler tahmin edilmez. Genel oyu hızlı seçimden değiştirmek o kişiye o dönem verdiğin özellik oyunu kaldırır. Oy silme ve sıfırlama işlemleri özellikleri de kaldırır.

Fotoğrafı oyuncunun kendisi veya yönetici ekleyebilir, değiştirebilir ve kaldırabilir. JPG, PNG ve WebP kabul edilir; telefon fotoğrafı cihazda uzun kenarı en fazla 720 piksel ve 220 KB veri adresine küçültülür. Fotoğraflar mevcut PIN oturumuyla, doğrudan tablo erişimi kapalı olarak veritabanında saklanır; ek Storage veya Supabase Auth kurulumu gerekmez. Fotoğraf yalnızca gerektiğinde indirilir, sürümüne göre bellekte tutulur; 15 saniyelik durum yenilemelerinde tekrar gönderilmez. Kadro herkese açık olduğu için kart fotoğrafları da herkese açıktır.

Mevcut v0.16 kurulumunu yükseltirken Supabase SQL düzenleyicisinde **`guncelleme-v017.sql`** dosyasını çalıştır. Yeni kurulumda yalnızca güncel `kurulum.sql` yeterlidir. Yükseltme dosyası oyuncuları, PINleri, oturumları ve puanları değiştirmez; tekrar çalıştırılabilir.

Gönderilen Mert, Mahir, Berat ve Volkan portrelerinin web için küçültülmüş kopyaları `fotograflar/` içindedir. Yerel sunucu bunları henüz fotoğraf kaydı bulunmayan ilgili oyunculara başlangıç fotoğrafı olarak ekler. Mevcut fotoğrafı veya kullanıcı tarafından kaldırılmış fotoğrafı tekrar eklemez. Canlı fotoğraflar **Kartım → Fotoğraf ekle** ya da yöneticinin oyuncu kartındaki aynı düğmesi ile değiştirilebilir.

### GitHub yayını ve fotoğraflar

- **Yeni Supabase projesi:** güncel `kurulum.sql` yeterlidir; oyuncu kartı tabloları ve fonksiyonları dahildir.
- **Mevcut v0.16 projesi:** `guncelleme-v017.sql` çalıştırılır. Dosyayı GitHub'a göndermek SQL'i Supabase'de kendiliğinden çalıştırmaz.
- **Site dosyaları:** `dist/` çıktısı GitHub Pages'de yayınlanır. GitHub Pages ayarlarında yayın kaynağı olarak GitHub Actions seçilir.
- **Yüklenen fotoğraflar:** tarayıcıdan Supabase'e gönderilir; `public.oyuncu_fotograflari` tablosunun `veri` alanında Base64 veri adresi olarak saklanır. GitHub deposuna yazılmaz; ayrı bir Storage bucket gerekmez. Fotoğrafı oyuncunun kendisi veya yönetici değiştirebilir; görüntüleme herkese açıktır.
- **Bu klasördeki portreler:** `fotograflar/` yayın paketine dahil edilmez. Yerel denemede görünen başlangıç fotoğrafları canlı Supabase'e otomatik taşınmaz. Canlı sitede yönetici olarak oyuncu kartlarını açıp **Fotoğraf ekle** ile bir kez yükle. Sonraki site yayınları bu kayıtları silmez.
- **Yerel veriler:** `.veri/` içindeki PIN, puan ve fotoğraflar canlıya otomatik aktarılmaz.

**Kartım → PNG indir** kartı 1020 × 1590 piksel, şeffaf arka planlı PNG olarak telefona veya bilgisayara indirir. Portre, baş kısmı korunarak kartın üst alanına oranlı yerleşir; indirme işlemi cihazda gerçekleşir. Fotoğrafsız kartlarda siluet kullanılır. Saha kadrosu, Atletico Yavuztürk ve Real Yavuztürk takımlarını altın ve buz mavisi çerçeveli mini kartlarla gösterir. Katılım durum mesajı ve kişisel katılım düğmesi kaldırılmıştır; maç kadrosunu yönetici seçer.

## Lig yarışı ve sade ekranlar (v0.18)

Yönetici **Lig → Lig yarışını yönet → Yarıştan çıkar** ile düzenli gelmeyen oyuncuyu sıralamadan çıkarabilir; **Geri al** ile tekrar dahil edebilir. Bu tercih tüm kullanıcılar ve lig görünümleri için geçerlidir. Hesap, PIN, fotoğraf, maç katılımı, geçmiş puanlar ve kart istatistikleri korunur. İşlem oyuncuyu geniş kadrodan silmez.

Yeni kurulumda güncel `kurulum.sql` yeterlidir. Mevcut v0.17 kurulumu için `supabase/migrations/20261225160529_league_participation.sql` dosyasını Supabase SQL düzenleyicisinde çalıştır. Daha eski bir kurulumda önce v0.17 yükseltmesini uygula. Yükseltmeler oyuncuları kendiliğinden lig dışına çıkarmaz.

Takımlar **Atletico Yavuztürk** ve **Real Yavuztürk** adıyla gösterilir. Maç ekranındaki dönem seçimi sahanın altındadır; Puanla ekranında dönem seçimi listenin sonundadır. Puanla ekranındaki başlangıç başlığı, tamamlanan oyuncu sayacı ve açıklama bağlantısı kaldırılmıştır. Puan dökümüne yönetici ekranından erişilebilir.

## Kadro indirme ve kart ışığı (v0.19)

Maç ekranında sahanın altındaki mevki uyumu satırında bulunan **Kadroyu indir** düğmesi ile iki takımı adları, fotoğrafları, puanları ve mevkileriyle paylaşabilirsin. Varsayılan **GIF**, 840 × 2030 piksel, 24 karelik ve 2,4 saniyelik döngüdür; elektrik akışı ve auralar hareketlidir. **PNG** seçeneği 1500 × 3625 piksel tek kare üretir. Dosya hazırlanırken ilerleme görünür; Vazgeç işlemi GIF kodlamasını durdurur. Dosyalar cihazda oluşturulur; ek sunucu, Storage veya CDN gerekmez. GIF kodlayıcısının sürümü ve lisansı `vendor/` içindedir.

Oyuncu kartında sürekli, yavaş folyo parıltısı vardır. Alt menü aşağı kaydırırken gizlenir, yukarı kaydırırken geri gelir; klavyeyle odaklandığında görünür kalır. Hareket azaltma tercihi açıksa kart ve saha animasyonları durur; GIF indirme yine açıkça seçilerek kullanılabilir.

Yönetici **Takımları düzenle → Takımları kaydet** ile o maçın takım üyelerini sabitler. Puanlar değişebilir, oyuncuların takım üyelikleri değişmez. **Otomatiğe dön** ile otomatik dağılım geri açılır. Maç kadrosu değiştirilirse eski takım seçimi temizlenir; sonraki maç kendi takım seçimiyle başlar.

## Yavuztürk Underground görünümü (v0.20)

Site ve oyuncu kartları **Yavuztürk Underground** kimliğini kullanır. Üst başlık altın varak çerçeveli ayrı bir paneldir; marka tek satırda, kullanıcı girişi yanında ve söz altında gösterilir. Başlıkta arma veya emoji kullanılmaz. GIF ve PNG çıktılarında iki takımın adıyla birlikte sitedekiyle aynı hesaplanan takım puanları gösterilir; bu dosyalarda mevki uyumu açıklaması bulunmaz. Sitede Kadroyu indir düğmesi mevki uyumu açıklamasının yanında yer alır.

Lig tablosu telefonlarda tüm sütunları yatay kaydırma olmadan gösterir. İsimler tek satırda kalır; tam isim oyuncu kartı açılarak görülebilir. iPhone 13 için 390 piksel CSS genişliği referans alınır; daha dar 320 piksel görünüm de kontrol edilir.
