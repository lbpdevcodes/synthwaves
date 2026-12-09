module TrackList
  # A list of TrackRows in Spotify's columns: #, Title, an optional Album
  # column, and the duration with the row's actions. The headings and the
  # rows share one grid, so every cell lines up under its heading.
  #
  # The rows sit together in one container, apart from the headings: a
  # row's play queues its siblings (song_row#playTracks), and the playlist
  # page's sortable controller drags them.
  class Component < ViewComponent::Base
    COLUMNS = "grid-cols-[auto_minmax(0,1fr)_auto]"
    ALBUM_COLUMNS = "#{COLUMNS} md:grid-cols-[auto_minmax(0,4fr)_minmax(0,3fr)_auto]"

    def initialize(album_column: false, headings: true, rows_data: {})
      @album_column = album_column
      @headings = headings
      @rows_data = rows_data
    end

    private

    attr_reader :rows_data

    def album_column? = @album_column
    def headings? = @headings

    def columns = album_column? ? ALBUM_COLUMNS : COLUMNS
  end
end
