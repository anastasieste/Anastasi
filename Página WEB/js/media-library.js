import { accountConfig } from './data/account-config.js';
import { galleryItems } from './data/content.js?v=1.8';
import { videoCover, videoPlayback } from './account.js?v=2.3';

export const maxSlides = 10;
export const groupPhoto = {
  ...galleryItems.find(item => item.id === 'grupal-provisional' && item.approved),
  key: 'local:grupal-provisional', source: 'Sitio', title: 'Foto grupal de Anástasi',
};

const feed = accountConfig.url + '/functions/v1/site-photos';
export async function sitePhotos() {
  const response = await fetch(feed);
  if (!response.ok) throw new Error('No se pudieron cargar las carpetas del sitio.');
  const data = await response.json();
  return ['carousel', 'about'].flatMap(section => (data[section] || []).map(({ id, version, width, height }, index) => {
    const source = section === 'carousel' ? 'Portada' : 'Nosotros';
    return {
      key: section + ':' + id, source, type: 'photo', title: source + ' · Foto ' + (index + 1),
      alt: 'Fotografía ' + (index + 1) + ' de Anástasi', width, height,
      src: feed + '?' + new URLSearchParams({ section, id, v: version }),
    };
  }));
}

export function galleryPhoto({ id, title, event_id, event_name }) {
  return {
    id, event_id, event_name, key: 'gallery:' + id, type: 'photo', source: 'Galería', title: title || 'Foto de Anástasi',
    alt: 'Foto de Anástasi', src: videoPlayback(id),
  };
}

export function galleryVideo({ id, title, has_cover, event_id, event_name }) {
  return {
    id, event_id, event_name, key: 'gallery:' + id, type: 'video', source: 'Video', title,
    src: videoPlayback(id), thumbnail: has_cover ? videoCover(id) : null,
  };
}

// Solo se muestran imágenes que la fuente pública sigue ofreciendo.
export function carouselPhotos(settings, photos) {
  const available = new Map(photos.filter(photo => photo.type === 'photo').map(photo => [photo.key, photo]));
  const keys = settings?.selection ?? [...available.keys()].filter(key => key.startsWith('carousel:'));
  const slides = [...new Set(keys)].map(key => available.get(key)).filter(Boolean).slice(0, maxSlides);
  return slides.length ? slides : [groupPhoto];
}
