module CollectionHero
  # The top of an album, playlist, smart playlist or artist page, as music
  # apps draw it: big art, an eyebrow ("Album"), the title, a meta line, then
  # Play and Shuffle, the page's own actions and a More menu.
  #
  # Play and Shuffle act on the page's play-all controller, which the page
  # puts around both the hero and its TrackList.
  class Component < ViewComponent::Base
    ART_FRAME = "w-40 h-40 lg:w-56 lg:h-56 flex-shrink-0 overflow-hidden art-lift"

    renders_one :art
    renders_one :byline
    renders_one :actions
    renders_one :menu

    def initialize(title:, eyebrow:, meta: [], round: false)
      @title = title
      @eyebrow = eyebrow
      @meta = meta
      @round = round
    end

    private

    attr_reader :title, :eyebrow, :meta

    def art_frame_classes = "#{ART_FRAME} #{@round ? "rounded-full" : "rounded-lg"}"

    def meta_line = meta.compact_blank.join(" · ")
  end
end
