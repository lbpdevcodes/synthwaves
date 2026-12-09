module TracksHelper
  LANGUAGE_NAMES = {
    "en" => "English", "es" => "Spanish", "fr" => "French",
    "de" => "German", "pt" => "Portuguese", "it" => "Italian",
    "nl" => "Dutch", "sv" => "Swedish", "no" => "Norwegian",
    "da" => "Danish", "fi" => "Finnish", "pl" => "Polish",
    "ru" => "Russian", "ar" => "Arabic", "tr" => "Turkish",
    "hu" => "Hungarian", "cs" => "Czech", "ro" => "Romanian",
    "el" => "Greek", "ja" => "Japanese", "ko" => "Korean",
    "zh" => "Chinese", "th" => "Thai", "vi" => "Vietnamese",
    "id" => "Indonesian", "hi" => "Hindi", "fa" => "Farsi",
    "he" => "Hebrew", "nb" => "Norwegian"
  }.freeze

  def format_duration(seconds)
    DurationFormatter.clock(seconds)
  end

  def duration_in_words(seconds)
    DurationFormatter.words(seconds)
  end

  # The song-row values the player reads (track_builder.js): what to play, and what the player bar and the
  # lock screen show. A track row, a Top Songs tile and the song page's Play all carry them.
  def song_row_data(track)
    {
      song_row_track_id_value: track.id,
      song_row_title_value: track.title,
      song_row_artist_value: track.artist.name,
      song_row_album_title_value: track.album.title,
      song_row_duration_value: (track.duration || 0).to_i,
      song_row_cover_url_value: (url_for(track.album.cover_image) if track.album.cover_image.attached?),
      song_row_is_podcast_value: (true if track.artist.podcast?),
      song_row_gain_db_value: track.loudness_gain_db,
      song_row_stream_url_value: (stream_track_path(track) if track.audio_file.attached?),
      song_row_youtube_video_id_value: (track.youtube_video_id if track.youtube?),
      **native_song_row_data(track)
    }.compact
  end

  def native_song_row_data(track)
    return {} unless native_url_builder

    {
      song_row_native_stream_url_value: native_url_builder.stream_url(track),
      song_row_native_cover_art_url_value: native_url_builder.cover_art_url(track.album)
    }
  end

  def language_name(code)
    LANGUAGE_NAMES[code] || code.upcase
  end

  def decade_label(decade)
    "#{decade}s"
  end
end
