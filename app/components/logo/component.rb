module Logo
  class Component < ViewComponent::Base
    def initialize(size: :md, icon: false, text: true)
      @size = size
      @icon = icon
      @text = text
    end

    private

    attr_reader :size

    def icon? = @icon
    def text? = @text

    def size_classes
      case size
      when :sm then "text-sm"
      when :md then "text-lg"
      when :lg then "text-3xl min-[400px]:text-4xl sm:text-5xl md:text-6xl lg:text-7xl font-bold"
      end
    end

    # The hero-sized wordmark wears the brand gradient; every other one is ink
    def wordmark_color = (size == :lg) ? "brand-wordmark" : "text-ink"

    def icon_wrapper_classes
      case size
      when :sm then "w-7 h-7 rounded-md border border-line"
      when :md then "w-9 h-9 rounded-lg border border-line"
      when :lg then "w-16 h-16 rounded-2xl border border-line"
      end
    end
  end
end
