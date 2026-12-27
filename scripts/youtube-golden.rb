# Writes what Rails' YouTube parsers answer for a wide set of inputs, for test/youtube/golden.test.ts to
# hold the Worker's port to. Run from the Rails checkout:
#   cd ../synthwaves && DATABASE_URL=sqlite3:../synthwaves-api/tmp/parity/rails.sqlite3 \
#     bundle exec ruby ../synthwaves-api/scripts/youtube-golden.rb > ../synthwaves-api/test/fixtures/youtube-golden.json
ENV["RAILS_ENV"] = "development"
require File.expand_path("config/environment", Dir.pwd)
require "json"

# Every double-quoted literal in the parsers' specs, plus inputs that reach each rule.
specs = %w[youtube_metadata_enricher youtube_playlist_artist youtube_release_note youtube_track_attribution youtube_url_parser]
literals = specs.flat_map { |name| File.read("spec/services/#{name}_spec.rb").scan(/"((?:[^"\\]|\\.)*)"/).flatten }
  .map { |text| text.gsub(/\\(.)/) { $1 == "n" ? "\n" : $1 } }.uniq

# Inputs that reach the rules where Ruby and JavaScript regexps part: \s is ASCII in Ruby, so a
# no-break space beside the noise stays; a squashed artist under 3 characters never confirms.
sharp = [
  "Song\u00a0(Official Video)", "Song\u00a0[Live]", "Song\u3000- Lyrics", "Xy - Song", "Xyz - Song",
  "FULL\u00a0ALBUM - X (Santana)", "Song\n(Official Video)", "Song [a\nb]", "Song [a\rb]", "Ab - Song (HD)", "Éabc - Song",
]
titles = sharp + literals + [
  "Boston - More Than a Feeling (Official Video)", "Boston - More Than a Feeling [HD]", "Song (feat. Someone)",
  "Song (Remix)", "Song (Live at Wembley)", "Artist - Song (Official Music Video) [4K]", "Song - Official Audio",
  "Song | Lyrics", "Song lyric", "Song (Lyric Video)", "Song (visualiser)", "Song (Visualizer)", "Song (Clip Officiel)",
  "Song (Remastered 2009)", "Song (remastered)", "  Spaced  -  Out  ", "A - ", " - B", "A - B - C", "Song (HQ) (Audio)",
  "Song [Official] (Video)", "Ünïcödé - Ballad", "Song - NBSP", "Song – En Dash", "", "   ",
  "Artist-Title", "Artist -Title", "(Official Video)", "[Live]", "Song HD", "Song 4k", "Song hq", "Video",
]
playlists = sharp + literals + [
  nil, "", "FULL ALBUM - SUPERNATURAL (Santana) (1999)", "Full Album: Tapestry (Carole King) (1971)",
  "álbum completo - Pies Descalzos (Shakira)", "Carlos Vives - Déjame entrar (Álbum 2001)",
  "Juan Luis Guerra (Greatest Hits Lyrics Videos)", "Greatest Hits - Juan Luis Guerra", "1999 - Prince",
  "The Best Of - Somebody", "Rock Collection", "A - B", "x - Song", "Full CD | Album (Mix) (Artist Name)",
  "disco completo — Los Ángeles Azules (Hits)", "Album (HD) (4K) (Remastered)", "Playlist", "Chill Mix 2020",
]
channels = ["Xy Music", "Xyz Music", "Abc Music", "Boston", "BostonVEVO", "Boston - Topic", "Rock Collection", "", nil, "dj", "Ünïcödé Official"]

notes = [
  "Provided to YouTube by Epic\n\nDon't Look Back · Boston\n\nDon't Look Back\n\n℗ 1978 Epic Records\n\nReleased on: 1978-08-02",
  "Provided to YouTube by Label\n\nSong · Artist · Featured\n\nAlbum\n\n℗ 7865311 Records DK\n\nReleased on: 2015-03-01",
  "Provided to YouTube by Label\n\nSong · Artist\n\nAlbum\n\n℗ 1899 Old\n\nReleased on: 1850-01-01",
  "Provided to YouTube by Label\n\nSong · Artist\n\nAlbum",
  "Provided to YouTube by Label\n\nJust a title\n\nAlbum\n\n℗ 2001 X",
  "Provided to YouTube by Label\r\n\r\n  Song · Artist  \r\n\r\n  Album  \r\n℗ 20011 X\r\nReleased on: 2011-05-05",
  "Some other description\nProvided to YouTube by Label\n\nSong · Artist",
  "", nil, "Provided to YouTube by",
  "Provided to YouTube by L\n\nSong · \n\nAlbum",
  "Provided to YouTube by L\n\nSong · Artist\n\nAlbum\n\n℗ #{Date.current.year + 1} Next\n\n",
  "Provided to YouTube by L\n\nSong · Artist\n\nAlbum\n\n℗ #{Date.current.year + 2} Future\n\nReleased on: 2020-01-01",
] + literals.select { |text| text.include?("Provided to YouTube") }

urls = literals.select { |text| text.include?("you") } + [
  "https://www.youtube.com/playlist?list=PLabc_123-XYZ", "https://youtube.com/watch?v=dQw4w9WgXcQ&list=PLx",
  "https://music.youtube.com/playlist?list=OLAK5uy_abc", "https://youtu.be/dQw4w9WgXcQ?list=PL1",
  "list=PLonly", "https://www.youtube.com/playlist?foo=1&list=", "https://www.youtube.com/playlist", "", nil,
]

enrich = ->(title, channel, playlist) {
  YoutubeMetadataEnricher.call(title: title, channel_name: channel, playlist_title: playlist).transform_values(&:to_s)
}
attribution = ->(title, description, channel, playlist) {
  YoutubeTrackAttribution.call(title: title, description: description, channel_name: channel, playlist_title: playlist)
    .to_h.transform_values { |value| value.is_a?(Symbol) ? value.to_s : value }
}

puts JSON.pretty_generate(
  enricher: titles.flat_map { |title| [nil, "A Playlist", "FULL ALBUM - X (Santana)"].map { |playlist| [title, "Some Channel", playlist] } }
    .concat(titles.first(20).map { |title| [title, "", nil] })
    .map { |args| {input: args, output: enrich.(*args)} },
  playlist_artist: playlists.map { |title| {input: title, output: YoutubePlaylistArtist.call(title)} },
  release_note: notes.map { |text| {input: text, output: YoutubeReleaseNote.parse(text)&.to_h} },
  url: urls.map { |url| {input: url, output: YoutubeUrlParser.extract_playlist_id(url)} },
  attribution: titles.first(50).product(channels).map { |title, channel| [title, nil, channel, "A Playlist"] }
    .concat(notes.map { |text| ["Some - Title", text, "Label - Topic", nil] })
    .concat(playlists.first(30).map { |playlist| ["Bare Song", nil, "Uploader", playlist] })
    .map { |args| {input: args, output: attribution.(*args)} }
)
