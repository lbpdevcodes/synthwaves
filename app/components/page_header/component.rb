module PageHeader
  # A page's title row: an optional link back to where the page sits, the
  # title in the display face, an optional subtitle, and the page's actions.
  class Component < ViewComponent::Base
    renders_one :actions

    def initialize(title:, subtitle: nil, back_label: nil, back_path: nil)
      @title = title
      @subtitle = subtitle
      @back_label = back_label
      @back_path = back_path
    end

    private

    attr_reader :title, :subtitle, :back_label, :back_path
  end
end
