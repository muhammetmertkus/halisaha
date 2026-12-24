# Ekspres Halısaha

7'ye 7 halısaha maçları için katılım, oyuncu puanlama ve otomatik takım oluşturma uygulaması.

- Varsayılan diziliş: kaleci + 3 defans + 2 orta saha + 1 forvet.
- İlk 14 katılımcı asıl kadro, sonraki oyuncular sıralı yedek.
- Oyuncu ortalamaları ilk puandan itibaren hesaplanır.
- Giriş yapan oyuncular kimin kime kaç puan verdiğini görebilir.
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
