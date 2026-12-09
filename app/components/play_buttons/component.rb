module PlayButtons
  # Play and Shuffle as Apple Music draws them: two labelled pills. They act on
  # the page's play-all controller, which wraps them and the page's songs.
  class Component < ViewComponent::Base
    PILL = "inline-flex items-center justify-center gap-2 rounded-full px-6 py-2.5 text-sm font-semibold " \
      "bg-primary text-on-primary hover:bg-primary-hover " \
      "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-interactive"

    def initialize(title:)
      @title = title
    end

    private

    attr_reader :title
  end
end
