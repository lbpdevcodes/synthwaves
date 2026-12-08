module Subsonic
  # What stored playlists hold that a Subsonic client can play: each one's tracks with audio, counted and their lengths
  # added up. One grouped query reads them for any number of playlists, so getPlaylists costs the same for 1 as for 60.
  # A track listed twice counts twice, as it plays twice.
  class PlaylistTotals
    NOTHING_PLAYABLE = [0, 0].freeze

    def initialize(playlists)
      @totals = PlaylistTrack.joins(:track).merge(Track.streamable)
        .where(playlist_id: playlists).group(:playlist_id)
        .pluck(:playlist_id, Arel.sql("COUNT(*)"), Arel.sql("SUM(tracks.duration)"))
        .to_h { |playlist_id, song_count, duration| [playlist_id, [song_count, duration.to_i]] }
    end

    # [song count, duration in whole seconds]
    def for(playlist) = totals.fetch(playlist.id, NOTHING_PLAYABLE)

    private

    attr_reader :totals
  end
end
