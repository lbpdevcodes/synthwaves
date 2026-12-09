module TrackRow
  class Component < ViewComponent::Base
    include TracksHelper

    # What a row and its TrackActions read from each track. A list preloads these, so its rows cost the same
    # number of queries however many there are.
    PRELOAD = [:artist, :audio_file_attachment, {album: {cover_image_attachment: :blob}}].freeze

    renders_one :leading
    renders_one :trailing

    # album_column: puts the album in a column of its own, for a TrackList
    # given album_column: too. show_art: shows the album's cover by the title.
    def initialize(track:, number: nil, link_title: false, link_subtitle: false,
      show_album: true, hide_artist_if: nil, show_duration: true, row_data: {},
      album_column: false, show_art: false)
      @track = track
      @number = number
      @link_title = link_title
      @link_subtitle = link_subtitle
      @show_album = show_album
      @hide_artist_if = hide_artist_if
      @show_duration = show_duration
      @row_data = row_data
      @album_column = album_column
      @show_art = show_art
    end

    private

    attr_reader :track, :number, :show_album, :hide_artist_if, :row_data

    def link_title? = @link_title
    def link_subtitle? = @link_subtitle
    def show_album? = @show_album
    def show_duration? = @show_duration

    def show_artist?
      return true if hide_artist_if.nil?
      track.artist != hide_artist_if
    end

    def album_column? = @album_column
    def show_art? = @show_art

    def album_in_subtitle? = show_album? && !album_column?

    def show_subtitle?
      show_artist? || album_in_subtitle?
    end

    def subtitle_parts
      parts = []
      parts << artist_part if show_artist?
      parts << album_part if album_in_subtitle?
      parts
    end

    def artist_part
      {text: track.artist.name, url: (helpers.artist_path(track.artist) if link_subtitle?)}
    end

    def album_part
      {text: track.album.title, url: (helpers.album_path(track.album) if link_subtitle?)}
    end

    def render_part(part)
      return part[:text] unless part[:url]

      render(Button::Component.new(label: part[:text], behavior: :navigation, link_url: part[:url], style: :inline_link, turbo_frame: "_top"))
    end
  end
end
