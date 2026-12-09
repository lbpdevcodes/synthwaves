module BottomTabBar
  class Component < ViewComponent::Base
    def initialize(current_path:, user:)
      @current_path = current_path
      @user = user
    end

    def tabs
      @tabs ||= [
        Navigation::Item.new(label: "Library", path: helpers.library_path, icon: :library, prefixes: %w[/library /playlists /favorites]),
        Navigation::Item.new(label: "Listen", path: helpers.music_path, icon: :listen, prefixes: %w[/music /artists /albums /tracks]),
        Navigation::Item.new(label: "Watch", path: helpers.tv_path, icon: :watch),
        Navigation::Item.new(label: "Search", path: helpers.search_path, icon: :search)
      ]
    end

    def tab_classes(tab)
      if navigation.current?(tab)
        "text-primary-strong"
      else
        "text-muted hover:text-ink"
      end
    end

    def icon_svg(tab)
      helpers.icon(tab.icon)
    end

    private

    def navigation
      @navigation ||= Navigation.new(tabs, @current_path)
    end
  end
end
