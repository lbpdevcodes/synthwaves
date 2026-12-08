module StatTile
  # One figure on the Stats page with its label under it: "10,536 Tracks".
  class Component < ViewComponent::Base
    def initialize(value:, label:)
      @value = value
      @label = label
    end

    private

    attr_reader :value, :label
  end
end
