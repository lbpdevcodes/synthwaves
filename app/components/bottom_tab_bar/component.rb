module BottomTabBar
  # The phone's (and any touch screen's) navigation, along the bottom edge
  # under the mini player: Home, Search, Library and Watch, as in Apple Music.
  # Library is current across every Listen page, so it stands in for the
  # sidebar's library section.
  class Component < ViewComponent::Base
    LIBRARY_PREFIXES = %w[/music /artists /albums /tracks /playlists /smart-playlists /favorites
      /internet-radio /external_streams /podcasts /play_histories /downloads /tv?tab=podcasts].freeze

    def initialize(current_path:, user:)
      @current_path = current_path
      @user = user
    end

    def tabs
      @tabs ||= [
        Navigation::Item.new(label: "Home", path: helpers.library_path, icon: :home),
        Navigation::Item.new(label: "Search", path: helpers.search_path, icon: :search),
        Navigation::Item.new(label: "Library", path: helpers.music_path, icon: :library, prefixes: LIBRARY_PREFIXES),
        Navigation::Item.new(label: "Watch", path: helpers.tv_path, icon: :watch, prefixes: %w[/tv /videos /folders])
      ]
    end

    def current?(tab) = navigation.current?(tab)

    def tab_classes(tab)
      current?(tab) ? "text-primary-strong" : "text-muted hover:text-ink"
    end

    private

    def navigation
      @navigation ||= Navigation.new(tabs, @current_path)
    end
  end
end
