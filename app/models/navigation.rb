# Decides which of a set of navigation items the current page belongs to, so
# the sidebar and the bottom tab bar mark the same place.
#
# An item covers a page when the page's path (with its query) starts with one
# of the item's prefixes at a boundary: "/albums" covers "/albums/3" and
# "/albums?page=2", never "/albums-archive". When several items cover a page,
# the closest one (the longest prefix) is current, so "/tv?tab=podcasts" is
# Podcasts, not Videos, and "/playlists/7" is that playlist, not All Playlists.
class Navigation
  BOUNDARIES = ["/", "?", "&"].freeze

  Item = Data.define(:label, :path, :icon, :prefixes) do
    def initialize(label:, path:, icon: nil, prefixes: [path])
      super
    end

    # How closely this item covers the page: its longest matching prefix's
    # length, or nil when it doesn't cover the page at all.
    def reach(fullpath)
      prefixes.select { |prefix| covers?(prefix, fullpath) }.map(&:length).max
    end

    private

    def covers?(prefix, fullpath)
      fullpath.start_with?(prefix) &&
        (fullpath.length == prefix.length || BOUNDARIES.include?(fullpath[prefix.length]))
    end
  end

  def initialize(items, fullpath)
    @items = items
    @fullpath = fullpath
  end

  def current?(item)
    item == current
  end

  private

  attr_reader :items, :fullpath

  def current
    @current ||= items.select { |item| item.reach(fullpath) }.max_by { |item| item.reach(fullpath) }
  end
end
