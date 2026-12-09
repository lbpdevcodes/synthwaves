module Lyrics
  class Component < ViewComponent::Base
    # @param track_id [Integer, nil] Pin to a specific track (e.g. show page). Nil = follow now-playing.
    # @param max_height [String] Tailwind max-height class
    # @param show_header [Boolean] Show "Lyrics" heading
    # @param text_class [String] The lyrics' type; the song page sets them large, as Apple Music does
    def initialize(track_id: nil, max_height: "max-h-[60vh]", show_header: false, live: false, text_class: "text-sm text-center")
      @track_id = track_id
      @max_height = max_height
      @show_header = show_header
      @live = live
      @text_class = text_class
    end
  end
end
