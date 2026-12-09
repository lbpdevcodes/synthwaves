# The page's own content: what the layout draws inside <main>, without the
# navigation, the player or anything else the layout puts around every page.
# A spec about one page reads this, so a link the navigation also shows
# can't make it pass or fail.
module PageContentHelpers
  def page_content = Nokogiri::HTML(response.body).at_css("main")

  def page_html = page_content.inner_html
end

RSpec.configure do |config|
  config.include PageContentHelpers, type: :request
end
