module Dropdown
  class Component < ViewComponent::Base
    POSITION_CLASSES = {
      left: "left-0",
      right: "right-0"
    }.freeze

    # Down opens under the trigger; up opens over it, for a trigger at the
    # foot of the screen (the sidebar's user menu, the player bar).
    DIRECTION_CLASSES = {
      down: "mt-2",
      up: "bottom-full mb-2"
    }.freeze

    renders_one :trigger

    def initialize(position: :right, width: "w-48", direction: :down, label: nil)
      @position = position.to_sym
      @width = width
      @direction = direction.to_sym
      @label = label
    end

    private

    attr_reader :position, :width, :direction, :label

    def position_class
      POSITION_CLASSES.fetch(position, POSITION_CLASSES[:right])
    end

    def direction_class
      DIRECTION_CLASSES.fetch(direction, DIRECTION_CLASSES[:down])
    end

    def menu_classes
      "absolute #{position_class} #{direction_class} #{width} bg-surface rounded-md shadow-lg border border-line py-1 z-50 hidden"
    end
  end
end
