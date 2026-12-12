// Veri revizyon sayacı: bir kayıt (stok işlemi, ters kayıt…) başarıyla yazıldığında artar.
// Ekranlar bu sayacı ErpDataContext üzerinden izleyip ilgili sorguları yeniler
// (spec §4.5: "her kayıttan sonra … ön yüz ilgili sorguları yeniler").
// Mock ve gerçek API modunda aynı şekilde çalışır.

type Listener = () => void

let revision = 0
const listeners = new Set<Listener>()

export function getRevision(): number {
  return revision
}

export function subscribeRevision(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function bumpRevision(): void {
  revision += 1
  for (const listener of listeners) listener()
}
