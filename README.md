# Yavuztürk Underground

7'ye 7 halısaha maçları için katılım, oyuncu puanlama ve otomatik takım oluşturma uygulaması.

- Varsayılan diziliş: kaleci + 2 defans + 3 orta saha + 1 forvet.
- İlk 14 katılımcı asıl kadro, sonraki oyuncular sıralı yedek.
- Oyuncu ortalamaları ilk puandan itibaren hesaplanır.
- Giriş yapan oyuncular kimin kime kaç puan verdiğini görebilir.
- Mobil alt menü, animasyonlu sekme geçişleri ve oyuncu kartları.
- Işıklı saha bağlantıları, oyuncu auraları ve büyük mevki rozetleri; asıl mevkide yeşil, yan mevkide turuncu, farklı mevkide kırmızı uyum göstergesi.
- Hız, Şut, Pas, Dribbling, Defans ve Fizik değerlendirmeleri; kartta 100 üzerinden puanlar.
- Oyuncunun veya yöneticinin değiştirebildiği ortak profil fotoğrafları.
- Ortak veri Supabase'de tutulur; site GitHub Pages'de yayınlanır.

Kurulum ve yerel çalıştırma: [BENIOKU.md](BENIOKU.md).

## Yayınlama

`main` dalına gönderilen değişiklikler testlerden sonra otomatik yayınlanır. Yayın adresi GitHub deposunun **Settings → Pages** bölümünde görünür.

```sh
npm ci
npm test
npm run build
```

Yalnızca `dist/` çıktısı siteye yüklenir. Yerel veritabanı, SQL kurulum dosyası ve test araçları yayın paketine girmez. `ayar.js` dosyasında yalnızca herkese açık Supabase publishable anahtarı kullanılır.
