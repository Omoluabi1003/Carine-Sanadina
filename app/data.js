/* Carine Sanadina — ground-up app client data module.
 * Every value here is extracted faithfully from the existing site's own
 * content (index.html sections, script.js CARINE_MUSIC_PLAYLIST and guide
 * knowledge base, content-platform.js catalog, content-reflections.js and
 * the English reflection strings in script.js). Nothing is invented:
 * no prices exist in the site data, so no book carries one. The single
 * price in this module is the one Paul set himself for the Dear Me
 * audiobook pre-order, and it lives only in the audiobook block below.
 * Media paths are LOCAL (audit Blocker B): audio and covers ship in the
 * site's own dist (see scripts/build.js staticRootAssets) instead of
 * streaming from raw.githubusercontent.com. */
(function () {
  'use strict';

  var RAW = '../';

  var data = {
    profile: {
      name: 'Carine Sanadina',
      mark: '../CS logo.png',
      role: 'Healthcare Professional | Author | Survivor Advocate | Emotional Wellness Voice',
      location: 'Jacksonville, Florida',
      heading: 'Turning pain into healing, survival into purpose, and stories into restoration.',
      portrait: '../0F2574B3-8BD8-42CF-B229-3CA96FA94214.webp',
      portraitAlt: 'Carine Sanadina official portrait',
      /* Tablet and desktop Home hero: the poster's concept rebuilt for
       * the wide frame (scripts/extract-hero-desktop.py). Both elements
       * are real pixels lifted from the poster PNG above: her whole
       * seated portrait, and the Carine Sanadina wordmark with its
       * crown and gold script. The motto lines are the poster's own
       * top-right words, set as text. */
      portraitWide: '../hero-desktop-portrait.webp',
      wordmarkWide: '../hero-desktop-wordmark.webp',
      mottoLines: ['Confidence.', 'Elegance.', 'Purpose.'],
      caption: 'Official portrait of Carine Sanadina — healing-centered stories with courage, faith, and restoration.',
      stats: [
        { value: '05', label: 'Books' },
        { value: '10', label: 'Songs' },
        { value: '10', label: 'Chapters' }
      ],
      quote: 'Pain may shape the story, but it does not get to own the ending.',
      discoveryTitle: 'What do you need today?',
      discoveryIntro: 'Find a gentle path through Carine’s stories, sound, reflections, and ways to connect.',
      discoveryKicker: 'Read · Listen · Reflect · Connect'
    },

    books: [
      {
        id: 'pain-nobody-saw',
        number: '01',
        title: 'The Pain Nobody Saw: A Hidden Story of Abuse and Survival',
        shortTitle: 'The Pain Nobody Saw',
        description: 'A raw memoir exposing the hidden reality of domestic abuse, cultural pressure, silent suffering, and the courageous path toward freedom, faith, and reclaimed self-worth.',
        cover: RAW + '049325d2-9ac2-4808-ab0f-289f958847c8.jpeg',
        buyUrl: 'https://www.amazon.com/Pain-Nobody-Saw-Hidden-Survival/dp/B0GPDL1BN3',
        buyLabel: 'Buy on Amazon',
        isbn: '9798248875788',
        themes: ['healing', 'resilience', 'domestic_violence_awareness', 'starting_over']
      },
      {
        id: 'if-its-red-toxic',
        number: '02',
        title: 'If It’s Red, It’s Toxic',
        shortTitle: 'If It’s Red, It’s Toxic',
        description: 'A bold guide to recognizing warning signs, emotional manipulation, spiritual danger, unhealthy attachments, and patterns that slowly drain peace, clarity, and purpose.',
        cover: RAW + 'd8dc62f7-2580-4ea4-849c-3ed6fbd94641.jpeg',
        buyUrl: 'https://www.amazon.com/If-Its-Red-Toxic/dp/B0GPDLJNH9',
        buyLabel: 'Buy on Amazon',
        isbn: '9798248873081',
        themes: ['relationships', 'red_flags', 'domestic_violence_awareness']
      },
      {
        id: 'road-to-sunshine',
        number: '03',
        title: 'The Road to Sunshine: A Journey of Struggles, Faith and Hope',
        shortTitle: 'The Road to Sunshine',
        description: 'A hope-filled reflection on enduring struggle, holding onto faith, and continuing the journey toward brighter days even when the road feels uncertain.',
        cover: RAW + '5c02f64d-5d18-4456-b8bf-3102a751bc86.jpeg',
        buyUrl: 'https://www.amazon.co.uk/Road-Sunshine-journey-struggles-faith-ebook/dp/B071FSC8K6',
        buyLabel: 'Buy on Amazon',
        isbn: '',
        themes: ['faith', 'hope', 'resilience', 'encouragement']
      },
      {
        id: 'after-the-storm',
        number: '04',
        title: 'After The Storm',
        shortTitle: 'After The Storm',
        description: 'A restoration-centered work honoring the quiet strength that follows hardship, helping readers look beyond survival toward healing, peace, and renewed possibility.',
        cover: RAW + 'f1b44262-8401-4cb3-a995-08788a969a55.jpeg',
        buyUrl: 'https://www.amazon.com/dp/B0HDKMLJ4T',
        buyLabel: 'Buy on Amazon',
        isbn: '9798191517889',
        themes: ['healing', 'restoration', 'starting_over', 'hope']
      },
      {
        id: 'dear-me',
        number: '05',
        title: 'Dear Me: Breaking the Cycle of Hurt in the Way We Raise Our Children',
        shortTitle: 'Dear Me',
        description: 'Carine’s newest book, written as an honest letter to herself and to every parent. Dear Me looks at how the way we were raised can follow us into the way we raise our own children, and how that cycle can change, starting with one parent who decides it ends with them.',
        cover: RAW + 'Dear-Me-Cover.png',
        coverClass: 'cover-full',
        comingSoon: true,
        buyUrl: '',
        buyLabel: '',
        isbn: '',
        themes: ['parenting', 'healing', 'family', 'starting_over']
      }
    ],

    /* Dear Me audiobook, sold as a pre-release inside this app only.
     * The Introduction is free for everyone. Every other chapter unlocks
     * with a personal code, checked on the server by /api/audiobook-unlock
     * against hashed codes (never plaintext, never in this file). Chapters
     * with no audio path yet are still being made; their files drop in by
     * adding the MP3 at the repo root (or its base64 text form, the way
     * the first three chapters travel), listing it in build.js
     * staticRootAssets and its decode list, and filling in the path and
     * duration here. */
    audiobook: {
      bookId: 'dear-me',
      heading: 'Dear Me Audiobook',
      statusLine: 'The audiobook is being made now. It is not fully available yet.',
      priceLine: 'Introduction — free to listen. The full audiobook is $21.',
      preOrderUrl: 'https://buy.stripe.com/7sYaEZ4xrehOd5ldVZ3gk05',
      preOrderLabel: 'Pre-order the audiobook — $21',
      /* Share card for the audiobook. The three parts stay separate,
       * the way Paul asked: the title in the share title, the
       * description in the share text (words only, never the link),
       * and the link in the share URL. The URL is the dedicated
       * share page, whose meta tags carry this same title and
       * description with the 3-D cover, so a shared link shows a
       * visual card instead of a bare link. */
      shareTitle: 'Dear Me Audiobook by Carine Sanadina',
      shareText: 'Hear the free Introduction and pre-order the full audiobook in Carine Sanadina’s app.',
      shareUrl: 'https://carine-sanadina.vercel.app/dear-me-audiobook.html',
      lockedNote: 'Coming with the full release',
      unlockedLine: 'Your code unlocked the full audiobook. Each chapter plays here as soon as it is finished.',
      codeLabel: 'Have a code? Enter it here',
      codePlaceholder: 'Your personal code',
      unlockLabel: 'Unlock',
      unlockingLabel: 'Checking…',
      wrongCode: 'That code did not work. Check the code and try again.',
      checkError: 'We could not check your code just now. Please try again.',
      endpoint: '/api/audiobook-unlock',
      unlockKey: 'carine-app-audiobook-dear-me',
      chapters: [
        { id: 'introduction', label: 'Introduction', title: 'Introduction', free: true, audio: RAW + 'Dear-Me-Introduction.mp3', duration: 482.33 },
        { id: 'chapter-one', label: 'Chapter One', title: 'The Parent I Became', audio: RAW + 'Dear-Me-Chapter-One-The-Parent-I-Became.mp3', duration: 1759.21 },
        { id: 'chapter-two', label: 'Chapter Two', title: 'When Correction Becomes Abuse', audio: RAW + 'Dear-Me-Chapter-Two-When-Correction-Becomes-Abuse.mp3', duration: 2123.40 },
        { id: 'chapter-three', label: 'Chapter Three', title: 'How Parents Shape Sibling Relationships', audio: RAW + 'Dear-Me-Chapter-Three-How-Parents-Shape-Sibling-Relationships.mp3', duration: 1871.28 },
        { id: 'chapter-four', label: 'Chapter Four', title: 'Making Home a Safe Place', audio: RAW + 'Dear-Me-Chapter-Four-Making-Home-a-Safe-Place.mp3', duration: 1916.69 },
        { id: 'chapter-five', label: 'Chapter Five', title: 'When Children Carry Adult Responsibilities', audio: RAW + 'Dear-Me-Chapter-Five-When-Children-Carry-Adult-Responsibilities.mp3', duration: 2236.70 },
        { id: 'conclusion', label: 'Conclusion', title: 'Dear Me, It Can Change with Me', audio: '', duration: null }
      ]
    },

    tracks: [
      {
        id: 'consolation', title: 'Consolation', artist: 'Carine Sanadina',
        cover: RAW + 'Consolation%20Cover.webp',
        audio: RAW + 'Consolation.mp3',
        duration: 242.712, mood: 'Healing comfort',
        description: 'Healing-centered comfort and hope',
        about: 'A tender song of comfort, reassurance, faith, and emotional restoration for hearts that need courage after hardship.',
        credits: 'Performed by Carine Sanadina. Music and lyrics rights remain with their respective owners.'
      },
      {
        id: 'gentillesse', title: 'La Gentillesse', artist: 'Carine Sanadina',
        cover: RAW + 'La%20Gentillesse.webp',
        audio: RAW + 'La%20Gentillesse.mp3',
        duration: 218.064, mood: 'Faith-filled kindness',
        description: 'Faith-filled kindness anthem',
        about: 'A faith-filled meditation on kindness as strength: compassion that protects dignity, restores atmosphere, and makes room for grace.',
        credits: 'Written by Paul Iyogun (Omoluabi).\nProduced by Paul Iyogun (Omoluabi).\nMastered by Paul Iyogun (Omoluabi).\nPerformed by Carine Sanadina.\nPresented by Omoluabi Productions.'
      },
      {
        id: 'wonderful', title: 'Wonderful', artist: 'Carine Sanadina',
        cover: RAW + 'Wonderful%20cover.webp',
        audio: RAW + 'Wonderful.mp3',
        duration: 230.28, mood: 'Joyful gratitude',
        description: 'Joyful praise and gratitude',
        about: 'A praise-filled expression of gratitude, joy, and wonder at God’s goodness through every season.',
        credits: 'Performed by Carine Sanadina. Music and lyrics rights remain with their respective owners.'
      },
      {
        id: 'womanifesto', title: 'Womanifesto', artist: 'Carine Sanadina',
        genre: 'Soukous • Rumba • Makossa Gospel',
        cover: RAW + '4B4AE259-EC5A-46A2-BB9A-355667A3C23C.webp',
        audio: RAW + 'Womanifesto%20(1).mp3',
        duration: 216.84, mood: 'Restoration • Feminine Strength • Grace • Healing',
        description: 'A soulful African gospel anthem celebrating feminine resilience, healing, grace, and victory through faith.',
        about: 'A soulful African gospel anthem celebrating feminine resilience, healing, grace, victory, identity, and restoration through faith.',
        credits: 'Written by Paul Iyogun (Omoluabi).\nProduced by Paul Iyogun (Omoluabi).\nMastered by Paul Iyogun (Omoluabi).\nPerformed by Carine Sanadina.\nPresented by Omoluabi Productions.'
      },
      {
        id: 'paranoia-persecutive', title: 'Paranoïa Persécutive', artist: 'Carine Sanadina',
        genre: 'Cinematic French',
        cover: RAW + '00243680-B36E-4587-8623-9AEFD1896D1A.webp',
        audio: RAW + 'Paranoi%CC%88a%20Perse%CC%81cutive.mp3',
        duration: 181.28, mood: 'Dark intuition • Protection • Street vigilance • Spiritual discernment',
        description: 'A cinematic French track exploring intuition, protection, and survival-minded awareness, where vigilance becomes both warning and wisdom.',
        about: 'A cinematic French track exploring intuition, protection, and survival-minded awareness, where vigilance becomes both warning and wisdom.',
        credits: 'Performed by Carine Sanadina. Music and lyrics rights remain with their respective owners.'
      },
      {
        id: 'reason', title: 'Reason', artist: 'Carine Sanadina',
        genre: 'Afropop',
        cover: RAW + 'D60D546C-83C3-401A-8C56-3B48FD5022E0.webp',
        audio: RAW + 'Reason.mp3',
        duration: 201.32, mood: 'Purpose • Hustle • Gratitude • Celebration',
        description: 'A joyful Afropop celebration of purpose, hustle, and the reason behind every season of growth.',
        about: 'Reason captures Carine Sanadina’s vibrant message of purpose, movement, and gratitude. It blends everyday hustle with celebratory energy, reminding listeners that every step, every dance, and every season of growth carries meaning.',
        credits: 'Artist: Carine Sanadina\nProduced by Omoluabi Productions\nPresented by Omoluabi Productions'
      },
      {
        id: 'halleluyah', title: 'Halleluyah', artist: 'Carine Sanadina',
        genre: 'Gospel Worship', language: 'Lingala',
        cover: RAW + 'Halleluyah%20Cover.webp',
        audio: RAW + 'Hallelujah.mp3',
        duration: 268.12, mood: 'Worship • Praise • Faith • Reverence • Spiritual Upliftment',
        description: 'A Lingala worship anthem celebrating God’s glory, majesty, and eternal praise through heartfelt adoration.',
        about: 'Halleluyah is a faith-filled Lingala worship song that exalts God through praise, gratitude, and reverence. Drawing inspiration from heavenly worship and the language of adoration, the song invites listeners into an atmosphere of spiritual reflection, joy, and devotion.',
        credits: 'Artist: Carine Sanadina\nLanguage: Lingala\nProduced by Omoluabi Productions\nPresented by Omoluabi Productions'
      },
      {
        id: 'hosanna', title: 'Hosanna', artist: 'Carine Sanadina',
        genre: 'Gospel Worship',
        cover: '../Hosanna.jpg',
        audio: RAW + 'Hosanna.mp3',
        duration: 246.76, mood: 'Worship • Praise • Faith • Adoration',
        description: 'A faith-filled song of praise and adoration.',
        about: 'Hosanna is a worship song inviting listeners into an atmosphere of praise, faith, and heartfelt adoration.',
        credits: 'Artist: Carine Sanadina\nPresented by Omoluabi Productions'
      },
      {
        id: 'matondo', title: 'Matondo', artist: 'Carine Sanadina',
        genre: 'Gospel Praise',
        cover: '../Matondo.jpeg',
        audio: RAW + 'Matondo.mp3',
        duration: 251.616, mood: 'Gratitude • Praise • Faith • Joy',
        description: 'A joyful gospel expression of gratitude and praise to God.',
        about: 'Matondo is a joyful song of thanksgiving that celebrates life, faith, and gratitude to God.',
        credits: 'Artist: Carine Sanadina\nPresented by Omoluabi Productions'
      },
      {
        id: 'work-on-me', title: 'Work On Me', artist: 'Carine Sanadina',
        cover: '../Work On Me.jpeg',
        audio: '../Work On Me.mp3',
        duration: 138.88, mood: '',
        description: 'A new track performed by Carine Sanadina.',
        about: 'Work On Me is performed by Carine Sanadina and produced by Omoluabi Productions.',
        credits: 'Performed by Carine Sanadina\nProduced by Omoluabi Productions'
      }
    ],

    defaultTrackId: 'halleluyah',
    musicIntro: 'A compact premium playlist of songs shaped by faith, tenderness, restoration, and praise.',
    musicDisclaimer: 'Music and media are presented for promotional listening and artist visibility. Rights remain with their respective owners. Unauthorized copying, redistribution, or commercial use is prohibited.',

    videos: {
      channelUrl: 'https://youtube.com/@cariotendre?si=HsyeKHavudAxk3tu',
      channelLabel: "Visit Carine's YouTube Channel",
      endpoint: '/api/youtube-videos',
      heading: 'Videos',
      subtitle: 'Watch Carine Sanadina’s music, reflections, and creative work without leaving the experience.',
      items: [
        { id: 'youtube-rmce92iuu3m', title: 'Halleluyah by Carine Sanadina', youtubeVideoId: 'RMce92iUU3M', thumbnail: 'https://img.youtube.com/vi/RMce92iUU3M/hqdefault.jpg', description: 'Watch this featured Carine Sanadina video in the website’s private, uninterrupted media experience.' },
        { id: 'youtube-afnhmh4wuks', title: 'Womanifesto', youtubeVideoId: 'aFnhMh4wUks', thumbnail: 'https://img.youtube.com/vi/aFnhMh4wUks/hqdefault.jpg', description: 'Discover another moment from Carine’s music, reflections, and healing-centered creative work.' },
        { id: 'youtube-qlwoxh2u5sk', title: 'Gentillesse', youtubeVideoId: 'qLWoxh2u5sk', thumbnail: 'https://img.youtube.com/vi/qLWoxh2u5sk/hqdefault.jpg', description: 'Experience Carine’s creative voice in an in-app video presentation designed to keep you present.' },
        { id: 'youtube-qah9qzngjny', title: 'Survivante de la violence conjugale, je sensible sur ce fleau', youtubeVideoId: 'qAh9qzNGjNY', thumbnail: 'https://img.youtube.com/vi/qAh9qzNGjNY/hqdefault.jpg', description: 'Continue with Carine’s official YouTube collection without leaving the website experience.' }
      ]
    },

    chapters: [
      {
        id: 'about',
        kicker: 'Chapter One · Her Voice',
        title: 'A voice of resilience, restoration, and human-centered healing.',
        readTime: '2 min',
        cover: '../0F2574B3-8BD8-42CF-B229-3CA96FA94214.webp',
        paragraphs: [
          'Carine Sanadina is a healthcare professional, author, artist, and survivor advocate whose work transforms lived pain into healing-centered literature and inspiration.',
          'Her work explores domestic violence survival, toxic relationships, emotional wounds, faith, resilience, motherhood, immigrant experience, and the journey from brokenness to restoration.',
          'Key facts: Carine Sanadina is a healthcare professional, author, artist, survivor advocate, and emotional wellness voice for domestic violence awareness, faith and restoration.'
        ]
      },
      {
        id: 'credentials',
        kicker: 'Chapter Two · Training',
        title: 'Professional Credentials',
        readTime: '1 min',
        cover: '',
        paragraphs: [
          'Carine completed formal training in Domestic Violence through Florida State College at Jacksonville. This educational achievement complements her advocacy work, healthcare background, and commitment to supporting survivors through education, awareness, and compassionate community engagement.',
          'Certificate of Completion — Domestic Violence, Florida State College at Jacksonville, June 22, 2009.'
        ]
      },
      {
        id: 'hidden-pain-visible-language',
        kicker: 'Reflection · Emotional Healing',
        title: 'When hidden pain finally receives language',
        readTime: '4 min',
        cover: RAW + '049325d2-9ac2-4808-ab0f-289f958847c8.jpeg',
        paragraphs: [
          'Inspired by The Pain Nobody Saw, this reflection centers the dignity of naming abuse, cultural pressure, and silent suffering without asking survivors to turn their pain into performance.'
        ],
        quote: 'Pain may shape the story, but it does not get to own the ending.',
        prompt: 'Where do you need gentler language for something you survived?'
      },
      {
        id: 'red-flags-peace',
        kicker: 'Reflection · Resilience',
        title: 'Red flags are invitations to protect your peace',
        readTime: '5 min',
        cover: RAW + 'd8dc62f7-2580-4ea4-849c-3ed6fbd94641.jpeg',
        paragraphs: [
          'A book-inspired note on recognizing emotional manipulation, spiritual danger, unhealthy attachments, and patterns that quietly drain clarity, confidence, and purpose.'
        ],
        quote: 'What costs your peace is asking for discernment.',
        prompt: 'What pattern has been asking you to choose clarity sooner?'
      },
      {
        id: 'road-to-sunshine-faith',
        kicker: 'Reflection · Faith & Hope',
        title: 'The road to sunshine can begin while the road is still hard',
        readTime: '3 min',
        cover: RAW + '5c02f64d-5d18-4456-b8bf-3102a751bc86.jpeg',
        paragraphs: [
          'Drawn from the hope-forward themes of The Road to Sunshine, this reflection honors struggle, faith, and the patient courage required to keep walking toward brighter days.'
        ],
        quote: 'Hope does not deny the storm; it keeps a lamp lit through it.',
        prompt: 'What small light can you carry into this week?'
      },
      {
        id: 'after-the-storm-restoration',
        kicker: 'Reflection · Restoration',
        title: 'After the storm, restoration can be quiet before it is visible',
        readTime: '4 min',
        cover: RAW + 'f1b44262-8401-4cb3-a995-08788a969a55.jpeg',
        paragraphs: [
          'A restoration-centered meditation for readers rebuilding peace after hardship, honoring the unseen strength that comes after survival.'
        ],
        quote: 'Healing often starts as a private decision to breathe again.',
        prompt: 'What would restoration look like if it did not need to be rushed?'
      },
      {
        id: 'kindness-as-practice',
        kicker: 'Reflection · Womanhood',
        title: 'Kindness can become a healing practice',
        readTime: '3 min',
        cover: RAW + 'La%20Gentillesse.webp',
        paragraphs: [
          'Inspired by La Gentillesse, this note treats kindness as more than softness: a daily discipline that protects dignity, repairs atmosphere, and opens room for grace.'
        ],
        quote: 'Gentleness can still be strong enough to change a room.',
        prompt: 'Where can kindness become a boundary, not a burden?'
      },
      {
        id: 'consolation-and-courage',
        kicker: 'Reflection · Emotional Growth',
        title: 'Consolation is not weakness; it is oxygen for courage',
        readTime: '3 min',
        cover: RAW + 'Consolation%20Cover.webp',
        paragraphs: [
          'A music-inspired reflection on receiving comfort without shame, especially when healing feels slow, private, or unfinished.'
        ],
        quote: 'Comfort gives courage somewhere safe to begin again.',
        prompt: 'What form of consolation would help you keep going today?'
      },
      {
        id: 'advocacy-with-tenderness',
        kicker: 'Reflection · Advocacy',
        title: 'Advocacy can be tender and still tell the truth',
        readTime: '4 min',
        cover: RAW + '0F2574B3-8BD8-42CF-B229-3CA96FA94214.png',
        paragraphs: [
          'A quiet note on speaking for survivors without turning pain into spectacle, choosing dignity, safety, faith, and restoration as the center of every conversation.'
        ],
        quote: 'Truth can be firm without losing tenderness.',
        prompt: 'Where can your voice protect dignity this week?'
      },
      {
        id: 'themes',
        kicker: 'Chapter · Focus',
        title: 'The themes at the heart of Carine’s work.',
        readTime: '1 min',
        cover: '',
        paragraphs: [
          'Domestic Violence Awareness · Emotional Healing · Toxic Relationship Recovery · Faith and Resilience · Women’s Empowerment · Self-Worth and Identity · Immigrant and Refugee Experience · Motherhood and Survival · Inspirational Writing · Human-Centered Care'
        ],
        quote: 'Survival is not the end of the story. Healing can become a language. Faith gives the broken places a future.'
      }
    ],

    storyIntro: {
      kicker: 'Your Healing Journey',
      heading: 'A path for this moment',
      reflectionsHeading: 'Healing notes inspired by Carine’s books, music, and restoration-centered themes.'
    },

    /* The signature set — features that could only be hers. Every line
     * below is drawn from content already in this module (chapter quotes,
     * the profile quote) or written in her themes as app copy; nothing is
     * presented as a quotation from her books beyond what the chapters
     * already carry. */
    signature: {
      checkin: {
        title: 'How is your heart today?',
        intro: 'Name today’s weather. Carine will meet you there — with a song, a chapter, and one line to carry.',
        giftLabel: 'For your heart today',
        monthTitle: 'This month’s weather',
        monthNote: 'Every day is weather. A quiet day is not a lost day.',
        colors: [
          { id: 'red', name: 'Red', meaning: 'In the storm — something feels toxic', trackId: 'consolation', chapterId: 'red-flags-peace' },
          { id: 'blue', name: 'Blue', meaning: 'Heavy — grieving, carrying a lot', trackId: 'gentillesse', chapterId: 'hidden-pain-visible-language' },
          { id: 'green', name: 'Green', meaning: 'Growing — steady, taking root', trackId: 'reason', chapterId: 'kindness-as-practice' },
          { id: 'gold', name: 'Gold', meaning: 'Grateful — shining, even a little', trackId: 'matondo', chapterId: 'road-to-sunshine-faith' }
        ]
      },
      road: {
        kicker: 'The Road to Sunshine',
        title: 'The Road to Sunshine',
        intro: 'Walk her story from the storm to the sunrise. Each milestone is a chapter — tap one to read.'
      },
      release: {
        title: 'Release the Red',
        intro: 'Some words were never yours to carry. Write one here — a lie you were told, a pain you never named — and watch it burn into a dove.',
        privacyLine: 'What you write here stays on this phone and is gone when it burns.',
        promptLabel: 'Or begin with one of these:',
        placeholder: 'Write the lie, or the pain…',
        buttonLabel: 'Release it',
        afterLine: 'Pain may shape the story, but it does not get to own the ending.',
        trackId: 'consolation',
        playLabel: 'Hear Consolation'
      },
      kintsugi: {
        title: 'Your journey',
        totalVeins: 12,
        note: 'Each day you return, one more vein of gold is drawn into the heart. Nothing is lost on the days between — repair keeps its own time.',
        lines: [
          'Every repair begins with a single line of gold.',
          'The cracks are not the end of the story.',
          'Gold is finding its way into what was broken.',
          'What was broken is becoming beautiful.',
          'Restored — and more precious for the repair.'
        ]
      },
      /* The dove is a REAL photograph everywhere it appears — Paul's
       * standing rule (given twice): never SVG line art, never a CSS dove.
       * Photo: "Graceful White Dove in Flight with Black Background" by
       * Raimundo Robas, via Pexels (Pexels License — free to use, no
       * attribution required; credited here as a courtesy).
       * https://www.pexels.com/photo/graceful-white-dove-in-flight-with-black-background-35985540/
       * Served from the app's own dist as carine-dove.webp (see build.js:
       * the binary ships in the repo as carine-dove.webp.b64 because the
       * repo push route is text-only, and the build decodes it). */
      dove: {
        title: 'Send a Dove',
        image: '../carine-dove.webp',
        imageAlt: 'A white dove rising with wings lifted against a black background',
        intro: 'Choose a line of hers to carry to someone who needs it today.',
        shareTitle: 'A dove from Carine Sanadina',
        shareLabel: 'Share',
        copyLabel: 'Copy the dove',
        copiedLabel: 'Copied — send it with love',
        whatsappLabel: 'Send via WhatsApp',
        lines: [
          'Pain may shape the story, but it does not get to own the ending.',
          'What costs your peace is asking for discernment.',
          'Hope does not deny the storm; it keeps a lamp lit through it.',
          'Healing often starts as a private decision to breathe again.',
          'Gentleness can still be strong enough to change a room.',
          'Comfort gives courage somewhere safe to begin again.',
          'Truth can be firm without losing tenderness.',
          'Survival is not the end of the story. Healing can become a language. Faith gives the broken places a future.'
        ]
      },
      releasePrompts: [
        'The lie that I am too much to love.',
        'The pain I never told anyone about.',
        'The words that were spoken over me.',
        'The shame that was never mine to carry.',
        'The fear that this is how it will always be.'
      ]
    },

    invite: {
      heading: 'Invite the voice. Share the story. Build a healing-centered moment.',
      body: 'Choose the gentlest path for your invitation—speaking, advocacy collaboration, media conversation, music partnership, or a book-centered gathering shaped by resilience, faith, and restoration.',
      disclaimer: 'This website does not establish agency, management, publishing, partnership, employment, or legal representation. Collaboration or booking discussions require separate written agreement.',
      endpoint: '/api/invite',
      sendLabel: 'Send invitation',
      sendingLabel: 'Sending…',
      sentLabel: 'Your invitation was sent',
      sentBody: 'Thank you. Your invitation details were delivered for Carine’s team to review. Every booking is confirmed by a separate written agreement.',
      sendError: 'Your invitation could not be sent just now. Your details are still here — try again, or send them with your email app instead.',
      mailtoLabel: 'Send with your email app',
      mailtoSubject: 'Invitation for Carine Sanadina',
      types: [
        { id: 'survivor-advocacy', title: 'Survivor advocacy', body: 'Story-informed support that honors courage, safety, dignity, and the long journey from survival toward restored identity.' },
        { id: 'domestic-violence-awareness', title: 'Domestic violence awareness', body: 'Conversations that help communities recognize hidden abuse, emotional manipulation, warning signs, and pathways toward help.' },
        { id: 'community-speaking', title: 'Community speaking engagements', body: 'Healing-centered talks for local programs, outreach events, book conversations, and resilience-focused community gatherings.' },
        { id: 'church-women', title: 'Church & women’s conference appearances', body: 'Faith-sensitive appearances for women’s ministries, church gatherings, conferences, and spaces centered on restoration and hope.' },
        { id: 'media-interviews', title: 'Media interviews', body: 'Thoughtful interview availability for conversations about memoir, music, healing after abuse, faith, and emotional restoration.' },
        { id: 'survivor-mentorship', title: 'Survivor mentorship initiatives', body: 'Mentorship-minded initiatives that encourage survivors to reclaim voice, rebuild confidence, and move forward with care.' }
      ],
      actions: [
        { label: 'Invite Carine to Speak', href: 'tel:+18633992856', primary: true },
        { label: 'Request Media Interview', href: 'tel:+18633992856', primary: false },
        { label: 'Discuss Music Collaboration', href: 'tel:+18633992856', primary: false },
        { label: 'Book Conversation', href: 'tel:+18633992856', primary: false },
        { label: 'Call Carine', href: 'tel:8633992856', primary: false }
      ],
      developer: {
        label: 'Website & technology inquiries',
        text: 'For website, AI, GIS, automation, or digital modernization inquiries, contact ETL GIS Consulting LLC.',
        email: 'etlgisconsulting@outlook.com',
        emailHref: 'mailto:etlgisconsulting@outlook.com?subject=Digital%20Project%20Inquiry',
        phoneLabel: '+1 (863) 399-2856',
        phoneHref: 'tel:+18633992856'
      },
      circle: {
        heading: 'Stay in the Circle',
        body: 'New reflections, music and words of encouragement from Carine.',
        endpoint: '/api/subscribe',
        emailLabel: 'Email address',
        submitLabel: 'Subscribe',
        notice: 'By subscribing, you choose to receive occasional updates. Every message will include an unsubscribe option.',
        success: 'Thank you. You’re in the circle.',
        failure: 'We could not subscribe you just now. Please try again later.',
        joining: 'Joining the circle…',
        invalid: 'Please enter a valid email address.'
      }
    },

    guide: {
      title: 'Ask Carine’s Guide',
      eyebrow: 'Healing-centered guide',
      welcome: 'Welcome. I’m Carine’s Guide — a compact guide to her story, books, music, advocacy, and healing-centered mission. How may I help you explore?',
      notice: 'This guide shares general information about Carine’s work and cannot replace professional, legal, medical, or crisis support.',
      placeholder: 'Type your question',
      sendLabel: 'Send',
      starters: [
        'What is Carine’s story?',
        'Which book should I start with?',
        'What is Womanifesto about?',
        'What does Carine advocate for?',
        'How can I invite Carine to speak?',
        'Show me her music.'
      ],
      answers: {
        biography: 'Carine Sanadina is a healthcare professional, author, artist, survivor advocate, and emotional wellness voice. Her work transforms lived pain into healing-centered literature, music, and inspiration rooted in faith, resilience, motherhood, immigrant experience, survival, and restoration.',
        bookPain: 'Start with The Pain Nobody Saw: A Hidden Story of Abuse and Survival for Carine’s hidden-abuse, survival, and healing-centered testimony.',
        bookToxic: 'For toxic relationships, start with If It’s Red, It’s Toxic. It centers red flags, emotional clarity, self-worth, and protecting your peace.',
        bookSunshine: 'For faith, hope, and restoration, start with The Road to Sunshine: A Journey of Struggles, Faith and Hope.',
        bookStorm: 'Choose After The Storm for recovery after hardship, peace after survival, and renewed possibility.',
        bookGeneral: 'Start with The Pain Nobody Saw for survival, If It’s Red, It’s Toxic for red flags, The Road to Sunshine for faith and hope, or After The Storm for recovery after hardship.',
        consolation: 'Consolation is about comfort, encouragement, faith, and emotional restoration.',
        gentillesse: 'La Gentillesse centers kindness, compassion, healing, and human connection.',
        wonderful: 'Wonderful is a praise-filled song of gratitude and God’s goodness.',
        womanifesto: 'Womanifesto is a Soukous, Rumba, and Makossa Gospel anthem about feminine resilience, healing, grace, victory, faith, identity, and restoration.',
        audiobook: 'Dear Me is available as an audiobook in this app. The Introduction is free to listen. The other chapters unlock with a personal code after pre-order.',
        musicGeneral: 'Carine’s featured music includes Consolation, La Gentillesse, Wonderful, Womanifesto, Paranoïa Persécutive, Reason, and Halleluyah.',
        advocacy: 'Carine advocates for domestic violence awareness, emotional healing, survivor empowerment, women’s self-worth, faith-centered restoration, toxic relationship recovery, and human-centered care.',
        booking: 'Use the contact section to request speaking, media, music collaboration, or advocacy conversations. Every booking requires a separate written agreement.',
        navigation: 'Use the app tabs to explore Listen, Books, Home, Story, and Invite. For invitations or media, choose Invite.',
        faith: 'Carine’s voice is warm, faith-centered, and restoration-oriented, with a focus on emotional healing, resilient self-worth, survivor dignity, women’s empowerment, motherhood, and hope after pain.',
        safety: 'I’m sorry you may be facing something urgent. If anyone is in immediate danger, contact local emergency services or a trusted professional now. This guide cannot replace professional, legal, medical, or crisis support.',
        unsure: 'I can share information available on Carine’s website, but this detail may need confirmation through the contact section.'
      }
    },

    languages: [
      { code: 'en', name: 'English' },
      { code: 'fr', name: 'Français' },
      { code: 'ln', name: 'Lingala' },
      { code: 'es', name: 'Español' },
      { code: 'sw', name: 'Swahili' },
      { code: 'yo', name: 'Yorùbá' },
      { code: 'de', name: 'Deutsch' },
      { code: 'ar', name: 'العربية' },
      { code: 'zh-CN', name: '中文' }
    ],

    splash: {
      src: '../carine-splash.mp4',
      poster: '../carine-splash-poster.jpg',
      sessionKey: 'carine-sanadina-film-splash-seen',
      dayKey: 'carine-app-splash-day',
      hardStopMs: 9000
    },

    install: {
      text: 'Enjoy Carine’s music, books, and healing-centered message anytime. Install the app for a smoother experience.',
      buttonLabel: 'Install App',
      laterLabel: 'Maybe Later',
      iosInstructions: 'To install this app on iPhone: tap the Share button, then choose Add to Home Screen.',
      title: 'Add the app to your device',
      eyebrow: 'Install Carine Sanadina'
    }
  };

  if (typeof window !== 'undefined') window.CARINE_APP_DATA = data;
  if (typeof module !== 'undefined' && module.exports) module.exports = data;
})();
