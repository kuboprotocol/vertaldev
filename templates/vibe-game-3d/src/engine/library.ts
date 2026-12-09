// Vertal Game Kit 3D · cinematic asset library (engine file, do not edit).
// Vetted CC0 (public-domain) assets mirrored by Vertal in its own storage, so games never depend on a third-party CDN.
// Every entry is CC0 1.0; the full list with sources is in LIB_BASE/LICENSES.md and shown in Credits.
export const LIB_BASE = "https://sccizjlpwezsgaxkclot.supabase.co/storage/v1/object/public/vgk-library/v1";

export const LIBRARY = {
  /** Rigged human bodies (65-bone UE-style skeleton), PBR skin with normal + roughness maps. */
  humanoids: { male: `${LIB_BASE}/humanoids/male.gltf`, female: `${LIB_BASE}/humanoids/female.gltf` },
  /** Hair, beard and brows rigged to the same skeleton (tinted by the character's hair colour). */
  hair: {
    short: `${LIB_BASE}/humanoids/hair/Hair_SimpleParted.gltf`,
    spiky: `${LIB_BASE}/humanoids/hair/Hair_Buzzed.gltf`,
    long: `${LIB_BASE}/humanoids/hair/Hair_Long.gltf`,
    curly: `${LIB_BASE}/humanoids/hair/Hair_Buns.gltf`,
    bun: `${LIB_BASE}/humanoids/hair/Hair_Buns.gltf`,
    beard: `${LIB_BASE}/humanoids/hair/Hair_Beard.gltf`,
    browsMale: `${LIB_BASE}/humanoids/hair/Eyebrows_Regular.gltf`,
    browsFemale: `${LIB_BASE}/humanoids/hair/Eyebrows_Female.gltf`,
  } as Record<string, string>,
  /** Motion-captured style clips on the same skeleton: idle, talk, walk, jog, crouch, sit, interact… */
  animations: `${LIB_BASE}/anims/ual1.glb`,
  /** HDR skies used for image-based lighting (the painted sky stays as the background). */
  hdri: {
    morning: `${LIB_BASE}/hdri/spruit_sunrise.hdr`,
    noon: `${LIB_BASE}/hdri/kloofendal_48d_partly_cloudy_puresky.hdr`,
    dusk: `${LIB_BASE}/hdri/venice_sunset.hdr`,
    night: `${LIB_BASE}/hdri/dikhololo_night.hdr`,
    moonless: `${LIB_BASE}/hdri/moonless_golf.hdr`,
  } as Record<string, string>,
};

export const LIBRARY_LICENSES = [
  "Cinematic characters: Quaternius Universal Base Characters + Universal Animation Library (CC0 1.0).",
  "Lighting skies: Poly Haven HDRIs (CC0 1.0).",
];

/** Every URL the cinematic tier may load (the offline/desktop packager downloads these). */
export function libraryUrls(): string[] {
  return [...Object.values(LIBRARY.humanoids), ...new Set(Object.values(LIBRARY.hair)), LIBRARY.animations, ...Object.values(LIBRARY.hdri)];
}
