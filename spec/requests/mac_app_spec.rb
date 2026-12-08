require "rails_helper"

# The Mac app ships from object storage. Every installed copy reads its
# update feed from synthwaves.fm, and people download it from here too, so
# the files can move without stranding a copy. Temporary redirects, because
# the target moves with each release.
RSpec.describe "Mac app", type: :request do
  let(:bucket) { "https://lbpdev.us-mia-1.linodeobjects.com/synthwaves/latest" }

  it "sends /download to the latest disk image" do
    get "/download"

    expect(response).to have_http_status(:found)
    expect(response).to redirect_to("#{bucket}/synthwaves.fm.dmg")
  end

  it "sends /appcast.xml to the update feed" do
    get "/appcast.xml"

    expect(response).to have_http_status(:found)
    expect(response).to redirect_to("#{bucket}/appcast.xml")
  end
end
