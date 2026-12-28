//! Cleaning a video before it is sealed.
//!
//! A phone writes more into a video than the picture and the sound: where it
//! was filmed, to a few metres; the phone's model; the version of its system;
//! the exact second. The app re-encodes every video first
//! (app/modules/video-prep-expo), which should already leave all of that
//! behind. "Should" is a claim about someone else's encoder, so this reads
//! the result: the same rule as for photos (app/src/messaging/jpegMetadata.ts).
//!
//! Here rather than in JavaScript or twice in Swift and Kotlin: the file is
//! up to 25 MB, the walk is fiddly, and one copy can be tested on a computer.
//!
//! An MP4 is a tree of boxes: four bytes of length, four of type, contents.
//! What this does, without moving a single byte (the sample tables hold
//! absolute positions, so nothing may shift):
//!
//! - `udta`, `meta` and `uuid` boxes, where every known kind of location,
//!   model and comment lives, become `free` boxes full of zeros;
//! - the creation and modification times in the headers become zero;
//! - the free text name of each track's handler becomes zeros;
//! - any box not on a short list of ones known to be harmless, and any track
//!   that is neither picture nor sound, refuses the whole video. A video that
//!   does not send is a nuisance; one that gives away a home address cannot
//!   be taken back.

use crate::SignalNativeError;

/// Boxes that only hold other boxes.
const CONTAINERS: &[&[u8; 4]] = &[b"moov", b"trak", b"mdia", b"minf", b"dinf", b"stbl", b"edts"];

/// Boxes that carry only what a player needs.
const HARMLESS: &[&[u8; 4]] = &[
    b"ftyp", b"mdat", b"mvhd", b"tkhd", b"mdhd", b"hdlr", b"vmhd", b"smhd", b"dref", b"stsd", b"stts",
    b"ctts", b"cslg", b"stss", b"stsc", b"stsz", b"stz2", b"stco", b"co64", b"elst", b"sdtp", b"sgpd",
    b"sbgp", b"tapt", b"iods",
];

/// Boxes that are emptied: the ones that describe the video in words, and the
/// ones that are padding by definition but may hold what was there before.
const EMPTIED: &[&[u8; 4]] = &[b"udta", b"meta", b"uuid", b"free", b"skip", b"wide"];

/// Takes the history out of an MP4, or refuses it.
///
/// Same length in and out: every position the file refers to stays valid.
#[uniffi::export]
pub fn clean_video(mut video: Vec<u8>) -> Result<Vec<u8>, SignalNativeError> {
    let end = video.len();
    let mut tracks = 0;
    walk(&mut video, 0, end, 0, &mut tracks).map_err(|reason| {
        SignalNativeError::Storage(format!("the video could not be cleaned: {reason}"))
    })?;
    if tracks == 0 {
        return Err(SignalNativeError::Storage("the video could not be cleaned: no tracks".into()));
    }
    Ok(video)
}

fn walk(data: &mut [u8], start: usize, end: usize, depth: usize, tracks: &mut usize) -> Result<(), String> {
    // Real files nest six deep. A forged one must not exhaust the stack.
    if depth > 8 {
        return Err("nested too deeply".into());
    }
    let mut at = start;
    while at < end {
        let (header, size) = read_header(data, at, end)?;
        let kind: [u8; 4] = data[at + 4..at + 8].try_into().unwrap();
        let body = at + header;
        let next = at + size;

        if EMPTIED.contains(&&kind) {
            data[at + 4..at + 8].copy_from_slice(b"free");
            data[body..next].fill(0);
        } else if CONTAINERS.contains(&&kind) {
            if &kind == b"trak" {
                *tracks += 1;
            }
            walk(data, body, next, depth + 1, tracks)?;
        } else if !HARMLESS.contains(&&kind) {
            return Err(format!("unknown part {:?}", String::from_utf8_lossy(&kind)));
        } else if &kind == b"mvhd" || &kind == b"tkhd" || &kind == b"mdhd" {
            forget_times(&mut data[body..next])?;
        } else if &kind == b"hdlr" {
            check_handler(&mut data[body..next])?;
        }
        at = next;
    }
    Ok(())
}

/// The header's length and the whole box's.
fn read_header(data: &[u8], at: usize, end: usize) -> Result<(usize, usize), String> {
    if end - at < 8 {
        return Err("cut short".into());
    }
    let short = u32::from_be_bytes(data[at..at + 4].try_into().unwrap()) as usize;
    let (header, size) = match short {
        // "To the end of the file", which only the last box may say.
        0 => (8, end - at),
        // The real length follows, in eight bytes.
        1 => {
            if end - at < 16 {
                return Err("cut short".into());
            }
            let long = u64::from_be_bytes(data[at + 8..at + 16].try_into().unwrap());
            (16, usize::try_from(long).map_err(|_| "impossible length")?)
        }
        n => (8, n),
    };
    if size < header || size > end - at {
        return Err("impossible length".into());
    }
    Ok((header, size))
}

/// Version, three bytes of flags, then the creation and modification times:
/// four bytes each, or eight in version 1.
fn forget_times(body: &mut [u8]) -> Result<(), String> {
    let times = if body.first() == Some(&1) { 16 } else { 8 };
    body.get_mut(4..4 + times).ok_or("cut short")?.fill(0);
    Ok(())
}

/// Version and flags, four reserved bytes, the kind of track, twelve reserved
/// bytes, then a name in words. A phone may add tracks of its own beside the
/// picture and the sound -- a running record of position is one of them.
fn check_handler(body: &mut [u8]) -> Result<(), String> {
    let kind = body.get(8..12).ok_or("cut short")?;
    if kind != b"vide" && kind != b"soun" {
        // QuickTime puts a second one in `minf` that only says "data by alias".
        if kind != b"alis" && kind != b"url " {
            return Err(format!("a track of another kind {:?}", String::from_utf8_lossy(kind)));
        }
    }
    if let Some(name) = body.get_mut(24..) {
        name.fill(0);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn boxed(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
        let mut out = ((body.len() + 8) as u32).to_be_bytes().to_vec();
        out.extend_from_slice(kind);
        out.extend_from_slice(body);
        out
    }

    fn handler(kind: &[u8; 4], name: &[u8]) -> Vec<u8> {
        let mut body = vec![0u8; 8];
        body.extend_from_slice(kind);
        body.extend_from_slice(&[0; 12]);
        body.extend_from_slice(name);
        boxed(b"hdlr", &body)
    }

    fn header(kind: &[u8; 4], version: u8) -> Vec<u8> {
        let mut body = vec![version, 0, 0, 0];
        body.extend_from_slice(&[0xAB; 16]);
        body.extend_from_slice(&[0x11; 80]);
        boxed(kind, &body)
    }

    fn track(kind: &[u8; 4]) -> Vec<u8> {
        let mdia = [header(b"mdhd", 0), handler(kind, b"Core Media Video\0")].concat();
        boxed(b"trak", &[header(b"tkhd", 0), boxed(b"mdia", &mdia)].concat())
    }

    fn video(extra: &[u8]) -> Vec<u8> {
        let moov = [header(b"mvhd", 0), track(b"vide"), track(b"soun"), extra.to_vec()].concat();
        [boxed(b"ftyp", b"isommp42"), boxed(b"mdat", b"picture and sound"), boxed(b"moov", &moov)].concat()
    }

    fn contains(data: &[u8], needle: &[u8]) -> bool {
        data.windows(needle.len()).any(|w| w == needle)
    }

    #[test]
    fn location_and_model_are_gone_and_nothing_moves() {
        let place = b"+38.7223-009.1393+010.000/";
        let udta = boxed(b"udta", &boxed(b"\xa9xyz", place));
        let meta = boxed(b"meta", b"com.apple.quicktime.model iPhone 15");
        let original = video(&[udta, meta].concat());
        let clean = clean_video(original.clone()).unwrap();
        assert_eq!(clean.len(), original.len());
        for secret in [&place[..], b"iPhone", b"Core Media", b"udta", b"meta"] {
            assert!(contains(&original, secret));
            assert!(!contains(&clean, secret), "{:?} survived", String::from_utf8_lossy(secret));
        }
        assert!(contains(&clean, b"picture and sound"));
        // Cleaning what is clean changes nothing.
        assert_eq!(clean_video(clean.clone()).unwrap(), clean);
    }

    #[test]
    fn times_are_zero_in_both_versions() {
        for (version, zeroed) in [(0u8, 8usize), (1, 16)] {
            let moov = [header(b"mvhd", version), track(b"vide")].concat();
            let clean = clean_video(boxed(b"moov", &moov)).unwrap();
            // moov header, mvhd header, version and flags.
            let at = 8 + 8 + 4;
            assert!(clean[at..at + zeroed].iter().all(|b| *b == 0));
            assert_ne!(clean[at + zeroed], 0, "more than the times was erased");
        }
    }

    #[test]
    fn leftovers_in_padding_are_erased() {
        let clean = clean_video([video(&[]), boxed(b"free", b"old location")].concat()).unwrap();
        assert!(!contains(&clean, b"old location"));
    }

    #[test]
    fn a_track_of_positions_is_refused() {
        assert!(clean_video(video(&track(b"meta"))).is_err());
    }

    #[test]
    fn an_unknown_part_is_refused() {
        assert!(clean_video(video(&boxed(b"gps0", b"x"))).is_err());
        assert!(clean_video([video(&[]), boxed(b"what", b"x")].concat()).is_err());
    }

    #[test]
    fn malformed_input_fails_without_panicking() {
        let good = video(&boxed(b"udta", b"x"));
        assert!(clean_video(Vec::new()).is_err());
        assert!(clean_video(b"not a video at all".to_vec()).is_err());
        for cut in 0..good.len() {
            let _ = clean_video(good[..cut].to_vec());
        }
        // Every byte of every header, wrong in turn.
        for index in 0..good.len() {
            for value in [0u8, 1, 0x7f, 0xff] {
                let mut bad = good.clone();
                bad[index] = value;
                let _ = clean_video(bad);
            }
        }
        // Boxes in boxes without end.
        let mut deep = boxed(b"moov", b"");
        for _ in 0..1000 {
            deep = boxed(b"moov", &deep);
        }
        assert!(clean_video(deep).is_err());
    }

    /// Real files, when given: SEIXO_TEST_VIDEOS=a.mp4;b.mp4
    #[test]
    fn real_files() {
        for path in std::env::var("SEIXO_TEST_VIDEOS").unwrap_or_default().split(';').filter(|p| !p.is_empty()) {
            let original = std::fs::read(path).unwrap();
            let clean = clean_video(original.clone()).unwrap_or_else(|e| panic!("{path}: {e}"));
            assert_eq!(clean.len(), original.len());
            std::fs::write(format!("{path}.clean.mp4"), clean).unwrap();
        }
    }
}
