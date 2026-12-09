module CollectionHero
  # The top of an album, playlist, smart playlist or song page, as Apple Music
  # draws it: the art, the title, a byline, a small meta line, then Play and
  # Shuffle pills, the page's own actions and a More menu. A phone centers it
  # all under the art.
  #
  # The pills act on the page's play-all controller, which the page puts
  # around both the hero and its TrackList. A page that plays some other way
  # (the song page) passes its own button as play_buttons.
  class Component < ViewComponent::Base
    ART_FRAME = "w-56 h-56 sm:w-48 sm:h-48 lg:w-60 lg:h-60 flex-shrink-0 overflow-hidden art-lift"

    renders_one :art
    renders_one :byline
    renders_one :play_buttons
    renders_one :actions
    renders_one :menu

    def initialize(title:, meta: [], round: false)
      @title = title
      @meta = meta
      @round = round
    end

    private

    attr_reader :title, :meta

    def art_frame_classes = "#{ART_FRAME} #{@round ? "rounded-full" : "rounded-lg"}"

    def meta_line = meta.compact_blank.join(" · ")
  end
end
