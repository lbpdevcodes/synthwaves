module Subsonic
  class PlaylistSerializer
    # Entries for a list of stored playlists, with every playlist's song count and duration read in one query.
    def self.to_entries(playlists, owner:)
      totals = PlaylistTotals.new(playlists)
      playlists.map { |playlist| entry(playlist, owner, *totals.for(playlist)) }
    end

    def self.to_entry(playlist, owner:) = to_entries([playlist], owner:).first

    def self.entry(playlist, owner, song_count, duration)
      {id: playlist.id.to_s, name: playlist.name, songCount: song_count, duration:, owner:, public: false}
    end
    private_class_method :entry
  end
end
