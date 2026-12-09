module Sidebar
  # The signed-in app's sidebar, on a large screen with a mouse: search, the
  # library's destinations, the user's playlists, Watch, Stats and the account
  # menu. Navigation picks the current page's item, as it does for the bottom
  # tab bar, so the two never disagree.
  class Component < ViewComponent::Base
    Item = Navigation::Item

    def initialize(current_path:, user:, playlists:)
      @current_path = current_path
      @user = user
      @playlists = playlists
    end

    def top_items
      @top_items ||= [
        Item.new(label: "Home", path: helpers.library_path, icon: :home),
        Item.new(label: "Radio", path: helpers.internet_radio_stations_path, icon: :radio, prefixes: %w[/internet-radio /external_streams])
      ]
    end

    def library_link
      @library_link ||= Item.new(label: "Library", path: helpers.music_path)
    end

    def library_items
      @library_items ||= [
        Item.new(label: "Recently Added", path: helpers.smart_playlist_path(:recently_added), icon: :clock),
        Item.new(label: "Artists", path: helpers.artists_path, icon: :artist),
        Item.new(label: "Albums", path: helpers.albums_path, icon: :album),
        Item.new(label: "Songs", path: helpers.tracks_path, icon: :song),
        Item.new(label: "Podcasts", path: helpers.tv_path(tab: "podcasts"), icon: :podcast, prefixes: [helpers.tv_path(tab: "podcasts"), "/podcasts"])
      ]
    end

    def playlist_shortcuts
      @playlist_shortcuts ||= [
        Item.new(label: "Favorites", path: helpers.smart_playlist_path(:favorites), icon: :heart, prefixes: [helpers.smart_playlist_path(:favorites), "/favorites"]),
        Item.new(label: "Smart Playlists", path: helpers.smart_playlists_path, icon: :smart),
        Item.new(label: "All Playlists", path: helpers.playlists_path, icon: :playlists)
      ]
    end

    def playlist_items
      @playlist_items ||= @playlists.map { |playlist| Item.new(label: playlist.name, path: helpers.playlist_path(playlist), icon: :playlist) }
    end

    def watch_items
      @watch_items ||= [Item.new(label: "Videos", path: helpers.tv_path, icon: :videos, prefixes: %w[/tv /videos /folders])]
    end

    def stats_item
      @stats_item ||= Item.new(label: "Stats", path: helpers.stats_path, icon: :stats)
    end

    def current?(item) = navigation.current?(item)

    def nav_link(item)
      link_to(item.path, class: item_classes(item), aria: {current: aria_current(item)}) do
        safe_join([helpers.icon(item.icon, css: "w-5 h-5 shrink-0"), tag.span(item.label, class: "truncate")])
      end
    end

    def item_classes(item)
      base = "flex items-center gap-3 rounded-md px-3 py-1.5 text-sm font-medium transition-colors"
      current?(item) ? "#{base} bg-raised text-primary-strong" : "#{base} text-muted hover:text-ink hover:bg-raised"
    end

    def heading_classes(item)
      base = "block px-3 mb-1 text-xs font-semibold uppercase tracking-wider transition-colors"
      current?(item) ? "#{base} text-primary-strong" : "#{base} text-muted hover:text-ink"
    end

    def aria_current(item) = current?(item) ? "page" : nil

    def display_name = @user.name.presence || @user.email_address

    def initial = display_name.first.upcase

    def admin? = @user.admin?

    private

    def navigation
      @navigation ||= Navigation.new(
        [*top_items, library_link, *library_items, *playlist_shortcuts, *playlist_items, *watch_items, stats_item],
        @current_path
      )
    end
  end
end
