import { getSupabaseClient } from '@/lib/supabase'

async function compressImageIfPossible(file: File, maxDimension = 800): Promise<Blob> {
  if (typeof document === 'undefined' || !file.type.startsWith('image/')) {
    return file
  }
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()

    return await new Promise<Blob>((resolve) => {
      canvas.toBlob((blob) => resolve(blob ?? file), 'image/webp', 0.84)
    })
  } catch {
    return file
  }
}

export async function uploadMediaFile(params: {
  bucket: 'player-photos' | 'team-logos'
  userId: string
  file: File
  slug: string
}): Promise<string> {
  const supabase = getSupabaseClient()
  const compressed = await compressImageIfPossible(params.file)
  const ext = compressed.type === 'image/webp' ? 'webp' : params.file.name.split('.').pop() || 'png'
  const safeSlug = params.slug.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'asset'
  const path = `${params.userId}/${safeSlug}-${Date.now()}.${ext}`

  const { error } = await supabase.storage.from(params.bucket).upload(path, compressed, {
    upsert: true,
    contentType: compressed.type || params.file.type,
  })
  if (error) throw error

  const { data } = supabase.storage.from(params.bucket).getPublicUrl(path)
  return data.publicUrl
}

export async function backupOriginalCsv(params: {
  userId: string
  auctionId: string
  file: File
}): Promise<string> {
  const supabase = getSupabaseClient()
  const path = `${params.userId}/${params.auctionId}/${Date.now()}-${params.file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`
  const { error } = await supabase.storage.from('csv-backups').upload(path, params.file, {
    upsert: false,
    contentType: 'text/csv',
  })
  if (error) throw error
  return path
}
